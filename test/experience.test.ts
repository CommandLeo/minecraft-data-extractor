import { describe, expect, test } from "bun:test";

import type Parser from "tree-sitter";

import { getJavaParser } from "#core/java";
import { parseExperienceClass, parseExperienceDrop } from "#features/blocks/parsers/experience";

function field(source: string): Parser.SyntaxNode {
  return getJavaParser().parse(source).rootNode.descendantsOfType("field_declaration")[0]!;
}

describe("experience drop", () => {
  test("reads uniform and constant ranges", () => {
    expect(
      parseExperienceDrop(
        field(`class A { Block X = register("x", p -> new DropExperienceBlock(UniformInt.of(2, 5), p)); }`),
      ),
    ).toEqual([2, 5]);
    expect(
      parseExperienceDrop(
        field(`class A { Block X = register("x", p -> new DropExperienceBlock(ConstantInt.of(3), p)); }`),
      ),
    ).toBe(3);
    expect(
      parseExperienceDrop(
        field(`class A { Block X = register("x", p -> new DropExperienceBlock(UniformInt.of(0, 0), p)); }`),
      ),
    ).toBe(0);
  });

  test("ignores blocks without a drop experience range", () => {
    expect(parseExperienceDrop(field(`class A { Block X = register("x", p -> new Block(p)); }`))).toBeNull();
    expect(
      parseExperienceDrop(field(`class A { Block X = register("x", p -> new DropExperienceBlock(unknown(), p)); }`)),
    ).toBeNull();
  });

  test("reads a DropExperienceBlock subclass constructor", () => {
    expect(
      parseExperienceClass(`
        class SculkBlock extends DropExperienceBlock {
          SculkBlock(Properties properties) {
            super(ConstantInt.of(1), properties);
          }
        }
      `),
    ).toBe(1);
  });

  test("reads a subclass whose constructor forwards the provider parameter", () => {
    expect(
      parseExperienceDrop(
        field(`class A { Block X = register("x", p -> new RedStoneOreBlock(UniformInt.of(1, 5), p)); }`),
        typeName => typeName === "RedStoneOreBlock" || typeName === "DropExperienceBlock",
      ),
    ).toEqual([1, 5]);
  });

  test("reads an inline spawnAfterBreak provider", () => {
    expect(
      parseExperienceClass(`
        class RedStoneOreBlock extends Block {
          protected void spawnAfterBreak(BlockState state, ServerLevel level, BlockPos pos, ItemStack tool, boolean dropExperience) {
            if (dropExperience) {
              this.tryDropExperience(level, pos, tool, UniformInt.of(1, 5));
            }
          }
        }
      `),
    ).toEqual([1, 5]);
  });

  test("reads a field provider and a local random sum", () => {
    expect(
      parseExperienceClass(`
        class SculkCatalystBlock extends BaseEntityBlock {
          private final IntProvider xpRange = ConstantInt.of(5);
          protected void spawnAfterBreak(BlockState state, ServerLevel level, BlockPos pos, ItemStack tool, boolean dropExperience) {
            if (dropExperience) {
              this.tryDropExperience(level, pos, tool, this.xpRange);
            }
          }
        }
      `),
    ).toBe(5);
    expect(
      parseExperienceClass(`
        class SpawnerBlock extends BaseEntityBlock {
          protected void spawnAfterBreak(BlockState state, ServerLevel level, BlockPos pos, ItemStack tool, boolean dropExperience) {
            if (dropExperience) {
              RandomSource random = level.getRandom();
              int magicCount = 15 + random.nextInt(15) + random.nextInt(15);
              this.popExperience(level, pos, magicCount);
            }
          }
        }
      `),
    ).toEqual([15, 43]);
  });
});

import { describe, expect, test } from "bun:test";

import { parseJavaSource } from "#core/java";
import { parseBlockPropertyDefaults } from "#features/blocks/defaults";
import { collectDynamicBlockMethods } from "#features/blocks/registry";

describe("BlockBehaviour.Properties defaults", () => {
  test("reads literals and enum initializers", () => {
    const defaults = parseBlockPropertyDefaults(`
      class BlockBehaviour {
        static class Properties {
          private float friction = 0.6F;
          private boolean hasCollision = true;
          private Function<BlockState, MapColor> mapColor = state -> MapColor.NONE;
          private SoundType soundType = SoundType.STONE;
        }
      }
    `);
    expect(defaults.get("friction")).toEqual({ kind: "number", value: 0.6 });
    expect(defaults.get("hasCollision")).toEqual({ kind: "boolean", value: true });
    expect(defaults.get("mapColor")).toEqual({ kind: "other" });
    expect(defaults.get("soundType")).toEqual({
      kind: "enum",
      value: "stone",
      object: "SoundType",
      field: "STONE",
    });
  });

  test("returns an empty map for missing source", () => {
    expect(parseBlockPropertyDefaults(undefined).size).toBe(0);
  });
});

describe("Blocks.java property helpers", () => {
  test("reads a helper that returns a local Properties variable", () => {
    const methods = collectDynamicBlockMethods(
      parseJavaSource(`
        class Blocks {
          private static Properties wallVariant(final Block standingBlock, final boolean copyName) {
            Properties wallProperties = Properties.ofFullCopy(standingBlock).overrideLootTable(standingBlock.getLootTable());
            if (copyName) {
              wallProperties = wallProperties.overrideDescription(standingBlock.getDescriptionId());
            }
            return wallProperties;
          }
        }
      `),
    );
    expect(methods.get("wallVariant")?.[0]?.propertiesNode.text).toStartWith("Properties.ofFullCopy(standingBlock)");
  });

  test("reads helpers with qualified types", () => {
    const methods = collectDynamicBlockMethods(
      parseJavaSource(`
        class Blocks {
          private static BlockBehaviour.Properties buttonProperties() {
            return BlockBehaviour.Properties.of().noCollision();
          }
          private static net.minecraft.world.level.block.Block button() {
            return register(BlockItemIds.BUTTON, ButtonBlock::new, BlockBehaviour.Properties.of().noCollision());
          }
        }
      `),
    );
    expect(methods.get("buttonProperties")?.[0]?.propertiesNode.text).toStartWith("BlockBehaviour.Properties.of()");
    expect(methods.get("button")?.[0]?.propertiesNode.text).toStartWith("BlockBehaviour.Properties.of()");
  });
});

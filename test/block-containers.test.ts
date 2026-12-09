import { describe, expect, test } from "bun:test";

import AdmZip from "adm-zip";

import { getClassHierarchy } from "#core/classfile";
import type { ClassRef, ModuleContext } from "#core/pipeline/module";
import { blockContainerModule } from "#features/blocks/modules/container";
import { blockEntityClass, isContainerBlock } from "#features/blocks/parsers/containers";
import type { BlockRowState } from "#features/blocks/types";
import type { BlockData } from "#types/block";

import { addClass } from "./class-file.ts";

const PREFIX = "net/minecraft/world/level/block/";
const BLOCK = `${PREFIX}Block`;
const BLOCK_ENTITY = `${PREFIX}BlockEntity`;
const CONTAINER = "net/minecraft/world/Container";

function blockSource(className: string, created: string): string {
  return `package net.minecraft.world.level.block;
    public class ${className} extends Block {
      public BlockEntity newBlockEntity(BlockPos pos, BlockState state) {
        return new ${created}(pos, state);
      }
    }`;
}

function buildZip(): AdmZip {
  const zip = new AdmZip();
  addClass(zip, BLOCK, "java/lang/Object");
  addClass(zip, BLOCK_ENTITY, "java/lang/Object");
  addClass(zip, "net/minecraft/world/WorldlyContainer", "java/lang/Object", [], [CONTAINER]);

  addClass(zip, `${PREFIX}ChestBlock`, BLOCK, ["newBlockEntity"]);
  addClass(zip, `${PREFIX}ChestBlockEntity`, BLOCK_ENTITY, [], [CONTAINER]);
  addClass(zip, `${PREFIX}FurnaceBlock`, BLOCK, ["newBlockEntity"]);
  addClass(zip, `${PREFIX}FurnaceBlockEntity`, BLOCK_ENTITY, [], ["net/minecraft/world/WorldlyContainer"]);
  addClass(zip, `${PREFIX}ComposterBlock`, BLOCK, [], ["net/minecraft/world/WorldlyContainerHolder"]);
  addClass(zip, `${PREFIX}DispenserBlock`, BLOCK, ["newBlockEntity"]);
  addClass(zip, `${PREFIX}DispenserBlockEntity`, BLOCK_ENTITY, [], [CONTAINER]);
  addClass(zip, `${PREFIX}DropperBlock`, `${PREFIX}DispenserBlock`);
  addClass(zip, `${PREFIX}BeaconBlock`, BLOCK, ["newBlockEntity"]);
  addClass(zip, `${PREFIX}BeaconBlockEntity`, BLOCK_ENTITY);
  addClass(zip, `${PREFIX}StoneBlock`, BLOCK);
  addClass(zip, `${PREFIX}NullEntityBlock`, BLOCK, ["newBlockEntity"]);
  return zip;
}

const sources = new Map<string, string>([
  [`${PREFIX}ChestBlock`, blockSource("ChestBlock", "ChestBlockEntity")],
  [`${PREFIX}FurnaceBlock`, blockSource("FurnaceBlock", "FurnaceBlockEntity")],
  [`${PREFIX}DispenserBlock`, blockSource("DispenserBlock", "DispenserBlockEntity")],
  [`${PREFIX}BeaconBlock`, blockSource("BeaconBlock", "BeaconBlockEntity")],
  [
    `${PREFIX}NullEntityBlock`,
    "package net.minecraft.world.level.block;\npublic class NullEntityBlock extends Block { }",
  ],
]);

const zip = buildZip();
const hierarchy = getClassHierarchy(zip, PREFIX);
const source = (name: string) => sources.get(name);
const internal = (simple: string) => hierarchy.internalName(simple)!;

describe("block containers", () => {
  test("follows the container interface directly and through an interface outside the hierarchy", () => {
    expect(isContainerBlock(hierarchy, source, internal("ChestBlock"))).toBe(true);
    expect(isContainerBlock(hierarchy, source, internal("FurnaceBlock"))).toBe(true);
  });

  test("counts holder blocks and inherited newBlockEntity overrides", () => {
    expect(isContainerBlock(hierarchy, source, internal("ComposterBlock"))).toBe(true);
    expect(isContainerBlock(hierarchy, source, internal("DropperBlock"))).toBe(true);
  });

  test("rejects blocks without a container", () => {
    expect(isContainerBlock(hierarchy, source, internal("StoneBlock"))).toBe(false);
    expect(isContainerBlock(hierarchy, source, internal("BeaconBlock"))).toBe(false);
    expect(isContainerBlock(hierarchy, source, internal("NullEntityBlock"))).toBe(false);
  });

  test("reports the created block entity class", () => {
    expect(blockEntityClass(hierarchy, source, internal("DropperBlock"))).toBe(`${PREFIX}DispenserBlockEntity`);
    expect(blockEntityClass(hierarchy, source, internal("StoneBlock"))).toBe(null);
  });

  test("decompiles only classes declaring newBlockEntity", () => {
    const refs = (
      blockContainerModule.classes as unknown as (context: { zip: AdmZip; dataVersion: number }) => readonly ClassRef[]
    )({
      zip,
      dataVersion: 0,
    });
    expect(refs.map(ref => ref.key).toSorted()).toEqual(
      [
        `${PREFIX}BeaconBlock`,
        `${PREFIX}ChestBlock`,
        `${PREFIX}DispenserBlock`,
        `${PREFIX}FurnaceBlock`,
        `${PREFIX}NullEntityBlock`,
      ].toSorted(),
    );
  });
});

describe("block.container module", () => {
  const ctx = { classHierarchy: hierarchy, source } as unknown as ModuleContext;
  const impl = blockContainerModule.create(ctx);

  function row(className: string | null): BlockData {
    const result = {} as BlockData;
    const state = { candidate: { className } } as unknown as BlockRowState;
    impl.apply?.(result, ctx, state);
    return result;
  }

  test("writes a boolean for every block", () => {
    expect(row("ChestBlock").hasContainer).toBe(true);
    expect(row("StoneBlock").hasContainer).toBe(false);
    expect(row(null).hasContainer).toBe(false);
  });
});

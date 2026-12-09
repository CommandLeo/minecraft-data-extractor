import { describe, expect, test } from "bun:test";

import AdmZip from "adm-zip";

import { getClassHierarchy } from "#core/classfile";
import type { ModuleContext } from "#core/pipeline/module";
import { classTraitsModule } from "#features/blocks/modules/class-traits";
import type { BlockRowState } from "#features/blocks/types";
import type { BlockData } from "#types/block";

import { addClass } from "./class-file.ts";

const PREFIX = "net/minecraft/world/level/block/";
const BLOCK = `${PREFIX}Block`;
const FALLABLE = `${PREFIX}Fallable`;

function buildZip(): AdmZip {
  const zip = new AdmZip();
  addClass(zip, BLOCK, "java/lang/Object");
  addClass(zip, FALLABLE, "java/lang/Object");
  addClass(zip, `${PREFIX}SimpleWaterloggedBlock`, "java/lang/Object");
  addClass(zip, `${PREFIX}EntityBlock`, "java/lang/Object");

  addClass(zip, `${PREFIX}WaterloggedStairBlock`, BLOCK, [], [`${PREFIX}SimpleWaterloggedBlock`]);
  addClass(zip, `${PREFIX}ChestBlock`, BLOCK, [], [`${PREFIX}EntityBlock`]);
  addClass(zip, `${PREFIX}FallingBlock`, BLOCK, [], [FALLABLE]);
  addClass(zip, `${PREFIX}SandBlock`, `${PREFIX}FallingBlock`);
  addClass(zip, `${PREFIX}BrushableBlock`, BLOCK, [], [FALLABLE]);
  addClass(zip, `${PREFIX}SpeleothemBlock`, BLOCK, [], [`${PREFIX}SimpleWaterloggedBlock`, FALLABLE]);
  addClass(zip, `${PREFIX}StoneBlock`, BLOCK);
  return zip;
}

const hierarchy = getClassHierarchy(buildZip(), PREFIX);
const ctx = { classHierarchy: hierarchy } as ModuleContext;
const impl = classTraitsModule.create(ctx);

function fallingBlock(className: string | null): boolean | undefined {
  const row = { id: "", name: "" } as BlockData;
  impl.apply!(row, ctx, { candidate: { className } } as unknown as BlockRowState);
  return row.fallingBlock;
}

describe("block class traits", () => {
  test("marks every Fallable block as falling, directly or through FallingBlock", () => {
    expect(fallingBlock("SandBlock")).toBe(true);
    expect(fallingBlock("BrushableBlock")).toBe(true);
    expect(fallingBlock("SpeleothemBlock")).toBe(true);
    expect(fallingBlock("StoneBlock")).toBe(false);
    expect(fallingBlock(null)).toBe(false);
  });
});

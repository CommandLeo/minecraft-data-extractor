import { describe, expect, test } from "bun:test";

import type { ModuleContext } from "#core/pipeline/module";
import { replaceableByLavaModule } from "#features/blocks/modules/replaceable-by-lava";
import type { BlockModuleImpl, BlockRowState } from "#features/blocks/types";
import type { BlockData } from "#types/block";

function apply(row: BlockData, blockId = "minecraft:stone", replaceable = row.replaceable === true): BlockData {
  const ctx = {} as ModuleContext;
  const impl = replaceableByLavaModule.create(ctx) as BlockModuleImpl;
  impl.apply?.(row, ctx, {
    candidate: { blockId },
    props: { replaceable },
  } as unknown as BlockRowState);
  return row;
}

describe("replaceableByLava", () => {
  test("follows replaceable and legacy solid", () => {
    expect(apply({ id: "minecraft:stone", name: "Stone", legacySolid: true }).replaceableByLava).toBe(false);
    expect(apply({ id: "minecraft:stone", name: "Stone", legacySolid: false }).replaceableByLava).toBe(true);
    expect(
      apply({ id: "minecraft:stone", name: "Stone", replaceable: true, legacySolid: true }).replaceableByLava,
    ).toBe(true);
  });

  test("keeps per-state legacy solid as a condition map", () => {
    expect(
      apply({
        id: "minecraft:oak_trapdoor",
        name: "Oak Trapdoor",
        legacySolid: { "open=false": true, "open=true": false },
      }).replaceableByLava,
    ).toEqual({ "open=false": false, "open=true": true });
  });

  test("end portals and gateways are never replaceable", () => {
    expect(apply({ id: "minecraft:end_portal", name: "End Portal" }, "end_portal").replaceableByLava).toBe(false);
    expect(apply({ id: "minecraft:end_gateway", name: "End Gateway" }, "end_gateway").replaceableByLava).toBe(false);
  });
});

import { describe, expect, test } from "bun:test";

import type { ModuleContext } from "#core/pipeline/module";
import { fluidFlowModule } from "#features/blocks/modules/fluid-flow";
import type { BlockModuleImpl, BlockRowState } from "#features/blocks/types";
import type { BlockTagData } from "#features/shared/block-tags";
import type { BlockData } from "#types/block";

function context(tagIds: string[], blockTagsMap: Map<string, string[]>): ModuleContext {
  const data: BlockTagData = {
    blockTagsMap,
    toolMap: new Map(),
    tagIds: new Set(tagIds),
  };
  return { data: () => data } as unknown as ModuleContext;
}

function applyFlow(tagIds: string[], blockTagsMap: Map<string, string[]>, row: BlockData): BlockData {
  const ctx = context(tagIds, blockTagsMap);
  const impl = fluidFlowModule.create(ctx) as BlockModuleImpl;
  const blockId = row.id.replace(/^minecraft:/, "");
  impl.apply?.(row, ctx, { candidate: { blockId } } as unknown as BlockRowState);
  return row;
}

describe("blocksFluidFlow", () => {
  test("reads the tag when it exists", () => {
    const tag = "minecraft:blocks_fluid_flow";
    const tags = new Map([
      ["minecraft:stone", [tag]],
      ["minecraft:dirt", []],
    ]);
    expect(applyFlow([tag], tags, { id: "minecraft:stone", name: "Stone" }).blocksFluidFlow).toBe(true);
    expect(applyFlow([tag], tags, { id: "minecraft:dirt", name: "Dirt" }).blocksFluidFlow).toBe(false);
  });

  test("falls back to legacy solid without the tag", () => {
    const empty = new Map<string, string[]>();
    expect(applyFlow([], empty, { id: "minecraft:stone", name: "Stone", legacySolid: true }).blocksFluidFlow).toBe(
      true,
    );
    expect(applyFlow([], empty, { id: "minecraft:stone", name: "Stone", legacySolid: false }).blocksFluidFlow).toBe(
      false,
    );
    expect(
      applyFlow([], empty, {
        id: "minecraft:oak_trapdoor",
        name: "Oak Trapdoor",
        legacySolid: { "open=false": true, "open=true": false },
      }).blocksFluidFlow,
    ).toEqual({ "open=false": true, "open=true": false });
  });
});

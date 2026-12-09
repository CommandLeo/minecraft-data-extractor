import { describe, expect, test } from "bun:test";

import type { ModuleContext } from "#core/pipeline/module";
import { hopperItemPickupModule } from "#features/blocks/modules/hopper-item-pickup";
import type { BlockRowState } from "#features/blocks/types";
import type { BlockData, ConditionalBoolean } from "#types/block";

const TAG = "minecraft:does_not_block_hoppers";

function pending(
  value: { hasContainer?: boolean; fullCube?: ConditionalBoolean },
  options: { blockId?: string; tags?: string[] } = {},
): ConditionalBoolean | undefined {
  const blockId = options.blockId ?? "oak_fence";
  const blockTagsMap = options.tags?.length ? new Map([[`minecraft:${blockId}`, options.tags]]) : new Map();
  const ctx = { data: () => ({ blockTagsMap }) } as unknown as ModuleContext;
  const impl = hopperItemPickupModule.create(ctx);
  const row = { ...value } as BlockData;
  impl.apply?.(row, ctx, { candidate: { blockId } } as unknown as BlockRowState);
  return row.blocksHopperItemPickup;
}

describe("block hopper item pickup", () => {
  test("is blocked by a container above the hopper regardless of shape", () => {
    expect(pending({ hasContainer: true, fullCube: false })).toBe(true);
    expect(pending({ hasContainer: true, fullCube: true })).toBe(true);
  });

  test("is blocked by a full collision cube", () => {
    expect(pending({ hasContainer: false, fullCube: true })).toBe(true);
    expect(pending({ hasContainer: false, fullCube: false })).toBe(false);
  });

  test("lets blocks in the does_not_block_hoppers tag through", () => {
    expect(pending({ hasContainer: false, fullCube: true }, { blockId: "beehive", tags: [TAG] })).toBe(false);
    expect(pending({ hasContainer: false, fullCube: true }, { blockId: "beehive", tags: [] })).toBe(true);
  });

  test("keeps the state dependence of the collision shape", () => {
    expect(
      pending({ hasContainer: false, fullCube: { "type=double": true, "type=bottom": false, "type=top": false } }),
    ).toEqual({
      "type=double": true,
      "type=bottom": false,
      "type=top": false,
    });
  });
});

import { describe, expect, test } from "bun:test";

import type { ModuleContext } from "#core/pipeline/module";
import { suffocationModule } from "#features/blocks/modules/suffocation";
import type { BlockRowState } from "#features/blocks/types";
import type { BlockData, ConditionalBoolean } from "#types/block";

const TAG = "minecraft:causes_suffocation";

function context(
  tags: string[],
  blockId = "oak_fence",
): { ctx: ModuleContext; impl: ReturnType<typeof suffocationModule.create> } {
  const ctx = {
    data: () => ({
      blockTagsMap: tags.length > 0 ? new Map([[`minecraft:${blockId}`, tags]]) : new Map(),
      tagIds: new Set(tags.length > 0 ? [TAG] : []),
    }),
    source: () => undefined,
  } as unknown as ModuleContext;
  return { ctx, impl: suffocationModule.create(ctx) };
}

function suffocates(
  fullCube: ConditionalBoolean,
  options: { tags?: string[]; override?: ConditionalBoolean; blockId?: string; className?: string } = {},
): ConditionalBoolean | undefined {
  const blockId = options.blockId ?? "oak_fence";
  const { ctx, impl } = context(options.tags ?? [TAG], blockId);
  const row = { fullCube } as BlockData;
  const state = {
    candidate: { blockId, className: options.className ?? "FenceBlock" },
    props: options.override === undefined ? {} : { suffocating: options.override },
  } as unknown as BlockRowState;
  impl.apply?.(row, ctx, state);
  return row.suffocating;
}

describe("block suffocation", () => {
  test("requires both the tag and a full collision cube", () => {
    expect(suffocates(true)).toBe(true);
    expect(suffocates(false)).toBe(false);
    expect(suffocates(true, { tags: [] })).toBe(false);
  });

  test("keeps the state dependence of the collision shape", () => {
    expect(suffocates({ "type=double": true, "type=bottom": false, "type=top": false })).toEqual({
      "type=double": true,
      "type=bottom": false,
      "type=top": false,
    });
  });

  test("uses the tagged full-cube map for shulker boxes", () => {
    expect(
      suffocates({ "open=false": true, "open=true": false }, { blockId: "shulker_box", className: "ShulkerBoxBlock" }),
    ).toEqual({ "open=false": true, "open=true": false });
  });

  test("keeps the 26.2 shulker fallback when the tag is absent", () => {
    expect(
      suffocates(
        { "open=false": true, "open=true": false },
        { tags: [], blockId: "shulker_box", className: "ShulkerBoxBlock" },
      ),
    ).toEqual({ "open=false": true, "open=true": false });
  });

  test("lets an explicit source predicate override the default", () => {
    expect(suffocates(false, { override: { "lit=true": true, "lit=false": false } })).toEqual({
      "lit=true": true,
      "lit=false": false,
    });
  });
});

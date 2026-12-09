import { describe, expect, test } from "bun:test";

import { obstructsCactus } from "#features/blocks/modules/interactions";
import { resolveLightTraits } from "#features/blocks/modules/light-traits";
import { computePushable, computeSticky, parsePinnedBlocks, parseStickyBlocks } from "#features/blocks/modules/push";
import { computeConductsRedstone, computeRedirectsRedstoneDust } from "#features/blocks/modules/redstone";
import { isWashedAwayByFluids } from "#features/blocks/modules/tags";
import type { BlockIdConstants } from "#features/blocks/parsers/block-id-constants";
import type { EvaluatedBlockProperties } from "#types/block";

const STICKY_BLOCKS = new Set(["slime_block", "honey_block"]);

const PISTON_STRUCTURE_RESOLVER = `
class PistonStructureResolver {
  private static boolean isSticky(final BlockState state) {
    return state.is(Blocks.SLIME_BLOCK) || state.is(Blocks.HONEY_BLOCK);
  }
}
`;

const PISTON_BASE_BLOCK = `
class PistonBaseBlock {
  public static boolean isPushable(BlockState state, Level level) {
    if (state.isAir()) return true;
    if (state.is(Blocks.OBSIDIAN) || state.is(Blocks.CRYING_OBSIDIAN)
        || state.is(Blocks.RESPAWN_ANCHOR) || state.is(Blocks.REINFORCED_DEEPSLATE)) {
      return false;
    }
    if (!state.is(Blocks.PISTON) && !state.is(Blocks.STICKY_PISTON)) {
      if (state.getDestroySpeed(level) == -1.0F) return false;
    } else if ((Boolean)state.getValue(EXTENDED)) {
      return false;
    }
    return !state.hasBlockEntity();
  }
}
`;

const BLOCK_IDS: BlockIdConstants = {
  itemIds: new Map([
    ["SLIME_BLOCK", "slime_block"],
    ["HONEY_BLOCK", "honey_block"],
    ["OBSIDIAN", "obsidian"],
    ["CRYING_OBSIDIAN", "crying_obsidian"],
    ["RESPAWN_ANCHOR", "respawn_anchor"],
    ["REINFORCED_DEEPSLATE", "reinforced_deepslate"],
    ["PISTON", "piston"],
    ["STICKY_PISTON", "sticky_piston"],
  ]),
  ids: new Map(),
};

const PINNED_BLOCKS = parsePinnedBlocks(PISTON_BASE_BLOCK, BLOCK_IDS);

describe("block interaction properties", () => {
  test("cactus is obstructed by solid blocks and lava", () => {
    expect(obstructsCactus(true, "stone")).toBe(true);
    expect(obstructsCactus(false, "lava")).toBe(true);
    expect(obstructsCactus(false, "water")).toBe(false);
    expect(obstructsCactus(false, "stone")).toBe(false);
  });

  test("only push_pull blocks can be pulled by a sticky piston", () => {
    expect(computeSticky(1, "push_pull", false, false, "", STICKY_BLOCKS, PINNED_BLOCKS)).toBe(true);
    expect(computeSticky(1, "normal", false, false, "", STICKY_BLOCKS, PINNED_BLOCKS)).toBe(true);
    expect(computeSticky(1, "push", false, false, "", STICKY_BLOCKS, PINNED_BLOCKS)).toBe(false);
    expect(computeSticky(1, "popped", false, false, "", STICKY_BLOCKS, PINNED_BLOCKS)).toBe(false);
    expect(computeSticky(-1, "push_pull", false, false, "", STICKY_BLOCKS, PINNED_BLOCKS)).toBe(false);
    expect(computeSticky(1, "push_pull", true, false, "", STICKY_BLOCKS, PINNED_BLOCKS)).toBe(false);
    expect(computeSticky(1.5, "normal", false, true, "piston", STICKY_BLOCKS, PINNED_BLOCKS)).toEqual({
      "extended=false": true,
      "extended=true": false,
    });
    expect(computeSticky(1, "normal", false, false, "obsidian", STICKY_BLOCKS, PINNED_BLOCKS)).toBe(false);
    expect(computeSticky(1, "block", false, false, "anvil", STICKY_BLOCKS, PINNED_BLOCKS)).toBe(false);
    expect(computeSticky(0.6, "normal", false, false, "slime_block", STICKY_BLOCKS, PINNED_BLOCKS)).toBe("partial");
    expect(computeSticky(0.6, "normal", false, false, "honey_block", STICKY_BLOCKS, PINNED_BLOCKS)).toBe("partial");
  });

  test("pushability understands both PushReaction naming schemes", () => {
    expect(computePushable(1, "normal", false, false, "stone", PINNED_BLOCKS)).toBe(true);
    expect(computePushable(1, "push_pull", false, false, "stone", PINNED_BLOCKS)).toBe(true);
    expect(computePushable(1, "block", false, false, "anvil", PINNED_BLOCKS)).toBe(false);
    expect(computePushable(1, "immoveable", false, false, "anvil", PINNED_BLOCKS)).toBe(false);
    expect(computePushable(1, "destroy", false, false, "torch", PINNED_BLOCKS)).toBe(false);
    expect(computePushable(1, "popped", false, false, "torch", PINNED_BLOCKS)).toBe(false);
    expect(computePushable(1, "normal", false, false, "obsidian", PINNED_BLOCKS)).toBe(false);
    expect(computePushable(1, "normal", true, false, "chest", PINNED_BLOCKS)).toBe(false);
    expect(computePushable(1, "normal", false, true, "piston", PINNED_BLOCKS)).toEqual({
      "extended=false": true,
      "extended=true": false,
    });
  });

  test("pinned blocks come from PistonBaseBlock.isPushable", () => {
    expect(PINNED_BLOCKS).toEqual(new Set(["obsidian", "crying_obsidian", "respawn_anchor", "reinforced_deepslate"]));
  });

  test("sticky blocks come from PistonStructureResolver.isSticky", () => {
    expect(parseStickyBlocks(PISTON_STRUCTURE_RESOLVER, BLOCK_IDS)).toEqual(STICKY_BLOCKS);
  });

  test("redstone dust redirect is directional only for directional overrides", () => {
    expect(computeRedirectsRedstoneDust("ObserverBlock", true, true)).toBe("directional");
    expect(computeRedirectsRedstoneDust("RepeaterBlock", true, true)).toBe("directional");
    expect(computeRedirectsRedstoneDust("RedstoneWireBlock", true, true)).toBe(true);
    expect(computeRedirectsRedstoneDust("JukeboxBlock", false, true)).toBe(true);
    expect(computeRedirectsRedstoneDust("StoneBlock", false, false)).toBe(false);
  });

  test("redstone conduction follows the full collision cube", () => {
    // Vanilla's default is isCollisionShapeFullBlock.
    expect(computeConductsRedstone({} as EvaluatedBlockProperties, true, false, true, false)).toBe(true);
    expect(computeConductsRedstone({} as EvaluatedBlockProperties, false, true, true, false)).toBe(false);
    expect(
      computeConductsRedstone(
        {} as EvaluatedBlockProperties,
        { "type=double": true, "type=bottom": false, "type=top": false },
        true,
        true,
        false,
      ),
    ).toEqual({ "type=double": true, "type=bottom": false, "type=top": false });
  });

  test("an explicit redstone conductor predicate wins over the shape", () => {
    expect(
      computeConductsRedstone({ isRedstoneConductor: false } as EvaluatedBlockProperties, true, false, true, false),
    ).toBe(false);
    expect(
      computeConductsRedstone({ isRedstoneConductor: true } as EvaluatedBlockProperties, false, true, true, false),
    ).toBe(true);
  });

  test("light traits follow the vanilla default and overrides", () => {
    expect(resolveLightTraits(true, false, false, null, null)).toEqual({ lightDampening: 1, blocksSkylight: true });
    expect(resolveLightTraits(true, false, true, null, null)).toEqual({ lightDampening: 1, blocksSkylight: true });
    expect(resolveLightTraits(true, false, false, null, true)).toEqual({ lightDampening: 0, blocksSkylight: false });
    expect(resolveLightTraits(true, false, false, 15, false)).toEqual({ lightDampening: 15, blocksSkylight: true });
  });

  test("fluid tags wash away non-container blocks", () => {
    const tag = "minecraft:washed_away_by_fluids";
    expect(isWashedAwayByFluids([tag], false)).toBe(true);
    expect(isWashedAwayByFluids([tag], true)).toBe(false);
    expect(isWashedAwayByFluids([], false)).toBe(false);
  });
});

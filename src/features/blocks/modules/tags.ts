import type { FeatureModule } from "#core/pipeline/module";
import type { BlockModuleImpl } from "#features/blocks/types";
import type { BlockTagData } from "#features/shared/block-tags";
import type { BlockData } from "#types/block";

const LIQUID_BLOCK_CONTAINER = "net/minecraft/world/level/block/LiquidBlockContainer";

export const blockTagsModule: FeatureModule<BlockData> = {
  id: "block.tags",
  group: "block",
  properties: [
    "blockTags",
    "dragonImmune",
    "witherImmune",
    "preferredToolType",
    "requiredToolTier",
    "washedAwayByFluids",
    "climbable",
    "resetsFallDamage",
    "obstructsTreeGrowth",
  ],
  requires: ["shared.block-tags"],
  create(ctx) {
    const tags = ctx.data<BlockTagData>("shared.block-tags");
    const liquidContainers = ctx.classHierarchy.classesImplementing(LIQUID_BLOCK_CONTAINER);
    const impl: BlockModuleImpl = {
      apply(row, _ctx, { candidate }) {
        const fullId = `minecraft:${candidate.blockId}`;
        const blockTags = tags.blockTagsMap.get(fullId) ?? [];
        row.blockTags = blockTags;
        row.dragonImmune = blockTags.includes("minecraft:dragon_immune");
        row.witherImmune = blockTags.includes("minecraft:wither_immune");
        row.washedAwayByFluids = isWashedAwayByFluids(
          blockTags,
          candidate.className !== null && liquidContainers.has(candidate.className),
        );
        row.climbable = blockTags.includes("minecraft:climbable");
        row.resetsFallDamage = blockTags.includes("minecraft:fall_damage_resetting");
        row.obstructsTreeGrowth =
          !blockTags.includes("minecraft:air") && !blockTags.includes("minecraft:replaceable_by_trees");
        const tool = tags.toolMap.get(fullId);
        if (tool?.tool) row.preferredToolType = tool.tool;
        if (tool?.tier) row.requiredToolTier = tool.tier;
      },
    };
    return impl;
  },
};

/** Tagged blocks are destroyed by flowing fluids unless a liquid container handles the fluid first. */
export function isWashedAwayByFluids(tags: readonly string[], isLiquidContainer: boolean): boolean {
  // 26.3+ only: 26.2 has no washed_away_by_fluids tag and uses blocksMotion plus explicit exclusions.
  return !isLiquidContainer && tags.includes("minecraft:washed_away_by_fluids");
}

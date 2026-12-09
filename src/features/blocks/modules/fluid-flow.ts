import type { FeatureModule } from "#core/pipeline/module";
import { mapConditional } from "#features/blocks/shapes/conditions";
import type { BlockModuleImpl } from "#features/blocks/types";
import type { BlockTagData } from "#features/shared/block-tags";
import type { BlockData } from "#types/block";

const FLUID_FLOW_TAG = "minecraft:blocks_fluid_flow";

export const fluidFlowModule: FeatureModule<BlockData> = {
  id: "block.fluid-flow",
  group: "block",
  properties: ["blocksFluidFlow"],
  requires: ["shared.block-tags", "block.collision-shapes"],
  create(ctx) {
    const tags = ctx.data<BlockTagData>("shared.block-tags");
    const hasTag = tags.tagIds.has(FLUID_FLOW_TAG);
    const impl: BlockModuleImpl = {
      apply(row, _ctx, { candidate }) {
        const blockTags = tags.blockTagsMap.get(`minecraft:${candidate.blockId}`) ?? [];
        if (hasTag) {
          row.blocksFluidFlow = blockTags.includes(FLUID_FLOW_TAG);
          return;
        }
        if (row.legacySolid === undefined) return;
        row.blocksFluidFlow = mapConditional<boolean>(
          row.legacySolid,
          solid => solid && candidate.blockId !== "cobweb" && candidate.blockId !== "bamboo_sapling",
        );
      },
    };
    return impl;
  },
};

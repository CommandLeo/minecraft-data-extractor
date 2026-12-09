import type { FeatureModule } from "#core/pipeline/module";
import { mapConditional } from "#features/blocks/shapes/conditions";
import type { BlockModuleImpl } from "#features/blocks/types";
import type { BlockTagData } from "#features/shared/block-tags";
import type { BlockData } from "#types/block";

const DOES_NOT_BLOCK_HOPPERS = "minecraft:does_not_block_hoppers";

export const hopperItemPickupModule: FeatureModule<BlockData> = {
  id: "block.hopper-item-pickup",
  group: "block",
  properties: ["blocksHopperItemPickup"],
  requires: ["block.container", "block.collision-shapes", "shared.block-tags"],
  create(ctx) {
    const tags = ctx.data<BlockTagData>("shared.block-tags");
    const impl: BlockModuleImpl = {
      apply(row, _ctx, { candidate }) {
        // A container above the hopper short-circuits item-entity pickup regardless of shape.
        if (row.hasContainer === true) {
          row.blocksHopperItemPickup = true;
          return;
        }
        const tagged = (tags.blockTagsMap.get(`minecraft:${candidate.blockId}`) ?? []).includes(DOES_NOT_BLOCK_HOPPERS);
        row.blocksHopperItemPickup = mapConditional<boolean>(row.fullCube ?? false, full => full && !tagged);
      },
    };
    return impl;
  },
};

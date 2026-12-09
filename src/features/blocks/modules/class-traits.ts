import { printWarning } from "#core/log";
import type { FeatureModule } from "#core/pipeline/module";
import type { BlockModuleImpl } from "#features/blocks/types";
import type { BlockData } from "#types/block";

const WATERLOGGED_INTERFACE = "net/minecraft/world/level/block/SimpleWaterloggedBlock";
const ENTITY_BLOCK_INTERFACE = "net/minecraft/world/level/block/EntityBlock";
const FALLABLE = "net/minecraft/world/level/block/Fallable";

export const classTraitsModule: FeatureModule<BlockData> = {
  id: "block.class-traits",
  group: "block",
  properties: ["waterloggable", "hasBlockEntity", "fallingBlock"],
  create(moduleCtx) {
    const waterloggableClasses = moduleCtx.classHierarchy.classesImplementing(WATERLOGGED_INTERFACE);
    const entityBlockClasses = moduleCtx.classHierarchy.classesImplementing(ENTITY_BLOCK_INTERFACE);
    if (waterloggableClasses.size === 0) {
      printWarning(`no block classes implementing ${WATERLOGGED_INTERFACE}`);
    }
    if (entityBlockClasses.size === 0) {
      printWarning(`no block classes implementing ${ENTITY_BLOCK_INTERFACE}`);
    }

    const impl: BlockModuleImpl = {
      apply(row, ctx, { candidate }) {
        row.waterloggable = candidate.className ? waterloggableClasses.has(candidate.className) : false;
        row.hasBlockEntity = candidate.className ? entityBlockClasses.has(candidate.className) : false;
        const internal = candidate.className ? ctx.classHierarchy.internalName(candidate.className) : undefined;
        row.fallingBlock = internal ? ctx.classHierarchy.implementsInterface(internal, FALLABLE) : false;
      },
    };
    return impl;
  },
};

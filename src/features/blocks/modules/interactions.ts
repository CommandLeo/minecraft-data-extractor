import type { FeatureModule } from "#core/pipeline/module";
import { mapConditional } from "#features/blocks/shapes/conditions";
import type { BlockModuleImpl } from "#features/blocks/types";
import type { BlockData } from "#types/block";

export const interactionsModule: FeatureModule<BlockData> = {
  id: "block.interactions",
  group: "block",
  properties: ["obstructsCactus"],
  requires: ["block.collision-shapes"],
  create() {
    const impl: BlockModuleImpl = {
      apply(row, _ctx, { candidate }) {
        row.obstructsCactus = mapConditional<boolean>(row.legacySolid ?? false, solid =>
          obstructsCactus(solid, candidate.blockId),
        );
      },
    };
    return impl;
  },
};

export function obstructsCactus(solid: boolean, blockId: string): boolean {
  // CactusBlock.canSurvive also treats a lava neighbour as blocking.
  return solid || blockId === "lava";
}

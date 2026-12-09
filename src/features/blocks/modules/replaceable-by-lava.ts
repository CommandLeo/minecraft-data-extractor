import type { FeatureModule } from "#core/pipeline/module";
import { mapConditional } from "#features/blocks/shapes/conditions";
import type { BlockModuleImpl } from "#features/blocks/types";
import type { BlockData } from "#types/block";

const NEVER_REPLACEABLE = new Set(["end_gateway", "end_portal"]);

export const replaceableByLavaModule: FeatureModule<BlockData> = {
  id: "block.replaceable-by-lava",
  group: "block",
  properties: ["replaceableByLava"],
  requires: ["block.material", "block.collision-shapes"],
  create() {
    const impl: BlockModuleImpl = {
      apply(row, _ctx, { candidate, props }) {
        if (NEVER_REPLACEABLE.has(candidate.blockId) || row.legacySolid === undefined) {
          row.replaceableByLava = false;
          return;
        }
        row.replaceableByLava = mapConditional<boolean>(row.legacySolid, solid => props.replaceable || !solid);
      },
    };
    return impl;
  },
};

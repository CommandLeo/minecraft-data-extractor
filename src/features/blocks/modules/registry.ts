import { UnsupportedFeature, type FeatureModule } from "#core/pipeline/module";
import { parseBlockIdConstants, type BlockIdConstants } from "#features/blocks/parsers/block-id-constants";
import type { BlockData } from "#types/block";

export interface BlockRegistryData {
  blockIds: BlockIdConstants;
}

export const blockRegistryModule: FeatureModule<BlockData> = {
  id: "block.registry",
  group: "block",
  implicit: true,
  properties: ["id", "name"],
  requires: ["shared.dye-colors", "shared.weathering-prefixes"],
  classes: [
    { key: "blocks", names: ["net/minecraft/world/level/block/Blocks"] },
    { key: "blockBehaviour", names: ["net/minecraft/world/level/block/state/BlockBehaviour"] },
    { key: "blockItemIds", names: ["net/minecraft/references/BlockItemIds"] },
    { key: "blockIds", names: ["net/minecraft/references/BlockIds"] },
  ],
  create(ctx) {
    const blockIds = parseBlockIdConstants(ctx.source("blockItemIds"), ctx.source("blockIds"));
    if (blockIds.itemIds.size === 0 || blockIds.ids.size === 0) {
      throw new UnsupportedFeature("block id constants were not found");
    }
    return { data: { blockIds } satisfies BlockRegistryData };
  },
};

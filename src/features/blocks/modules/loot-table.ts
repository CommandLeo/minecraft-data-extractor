import { UnsupportedFeature, type FeatureModule } from "#core/pipeline/module";
import type { BlockModuleImpl } from "#features/blocks/types";
import type { BlockLootTableData } from "#features/shared/block-loot-tables";
import { parseBlockItemIds } from "#features/shared/id-constants";
import type { BlockData } from "#types/block";

export const blockLootTableModule: FeatureModule<BlockData> = {
  id: "block.loot-table",
  group: "block",
  properties: ["requiresSilkTouch"],
  requires: ["shared.block-loot-tables"],
  classes: [{ key: "blockItemIds", names: ["net/minecraft/references/BlockItemIds"] }],
  create(ctx) {
    const ids = parseBlockItemIds(ctx.source("blockItemIds"));
    if (ids.blocks.size === 0) throw new UnsupportedFeature("BlockItemIds fields were not found");
    const blockToItem = new Map<string, string>();
    for (const [field, block] of ids.blocks) {
      const item = ids.items.get(field);
      if (item) blockToItem.set(block, item);
    }

    const loot = ctx.data<BlockLootTableData>("shared.block-loot-tables");
    const impl: BlockModuleImpl = {
      apply(row, _ctx, { candidate }) {
        const item = blockToItem.get(candidate.blockId) ?? candidate.blockId;
        row.requiresSilkTouch = loot.drops.get(`minecraft:${candidate.blockId}`)?.get(`minecraft:${item}`) === true;
      },
    };
    return impl;
  },
};

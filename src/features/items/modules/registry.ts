import { UnsupportedFeature, type FeatureModule } from "#core/pipeline/module";
import {
  parseBlockItemFieldIds,
  parseItemFieldIds,
  parseItemIdConstants,
} from "#features/items/parsers/item-id-constants";
import type { ItemRegistryData } from "#features/items/types";
import { parseBlockItemIds, parseStringFactoryIds } from "#features/shared/id-constants";
import type { ItemData } from "#types/item";

export const itemRegistryModule: FeatureModule<ItemData> = {
  id: "item.registry",
  group: "item",
  implicit: true,
  properties: ["id", "name"],
  requires: ["shared.dye-colors", "shared.weathering-prefixes"],
  classes: [
    { key: "items", names: ["net/minecraft/world/item/Items"] },
    { key: "blocks", names: ["net/minecraft/world/level/block/Blocks"] },
    { key: "itemIds", names: ["net/minecraft/references/ItemIds"] },
    { key: "blockItemIds", names: ["net/minecraft/references/BlockItemIds"] },
    { key: "entityTypeIds", names: ["net/minecraft/world/entity/EntityTypeIds"] },
    { key: "decoratedPotPatterns", names: ["net/minecraft/world/level/block/entity/DecoratedPotPatterns"] },
    { key: "trimPatterns", names: ["net/minecraft/world/item/equipment/trim/TrimPatterns"] },
    { key: "jukeboxSongs", names: ["net/minecraft/world/item/JukeboxSongs"] },
  ],
  create(ctx) {
    const blockItemIds = parseBlockItemIds(ctx.source("blockItemIds"));
    const entityIds = parseStringFactoryIds(ctx.source("entityTypeIds"));
    const ids = parseItemIdConstants(ctx.source("itemIds"), ctx.source("blockItemIds"), {
      entityIds,
      potteryIds: parseStringFactoryIds(ctx.source("decoratedPotPatterns")),
      trimIds: parseStringFactoryIds(ctx.source("trimPatterns")),
      songIds: parseStringFactoryIds(ctx.source("jukeboxSongs")),
    });
    if (ids.items.size === 0 || ids.blockItems.size === 0) {
      throw new UnsupportedFeature("item id constants were not found");
    }
    const fields = parseItemFieldIds(ctx.source("items"), ids);
    if (fields.size === 0) throw new UnsupportedFeature("no Items.java fields were found");
    const blockFields = parseBlockItemFieldIds(ctx.source("blocks"), blockItemIds);
    return { data: { ids, fields, blockFields, entityIds } satisfies ItemRegistryData };
  },
};

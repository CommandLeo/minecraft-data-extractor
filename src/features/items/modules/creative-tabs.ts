import { UnsupportedFeature, type FeatureModule } from "#core/pipeline/module";
import { parseCreativeTabs } from "#features/items/parsers/creative-tabs";
import { buildItemsFieldMap } from "#features/items/parsers/creative-tabs";
import type { ItemModuleImpl, ItemRegistryData } from "#features/items/types";
import type { DyeColorData } from "#features/shared/dye-colors";
import type { WeatheringPrefixData } from "#features/shared/weathering-prefixes";
import type { ItemData } from "#types/item";

export const creativeTabsModule: FeatureModule<ItemData> = {
  id: "item.creative-tabs",
  group: "item",
  properties: ["creativeTabs"],
  requires: ["item.registry", "shared.dye-colors", "shared.weathering-prefixes"],
  classes: [{ key: "creativeModeTabs", names: ["net/minecraft/world/item/CreativeModeTabs"] }],
  create(ctx) {
    const source = ctx.source("creativeModeTabs");
    const itemsSource = ctx.source("items");
    if (!source || !itemsSource) {
      throw new UnsupportedFeature("CreativeModeTabs or Items source is missing");
    }
    const fieldMap = buildItemsFieldMap(itemsSource, ctx.data<ItemRegistryData>("item.registry").fields);
    const tabs = parseCreativeTabs(
      source,
      fieldMap,
      ctx.lang,
      ctx.data<DyeColorData>("shared.dye-colors").colors,
      ctx.data<WeatheringPrefixData>("shared.weathering-prefixes"),
    );
    const impl: ItemModuleImpl = {
      apply(row, _ctx, { candidate }) {
        row.creativeTabs = tabs.get(`minecraft:${candidate.id}`) ?? [];
      },
    };
    return impl;
  },
};

import { UnsupportedFeature, type FeatureModule } from "#core/pipeline/module";
import { parseContextIntData } from "#features/items/parsers/context-int";
import type { ItemRegistryData } from "#features/items/types";
import type { TagIdData } from "#features/shared/tag-ids";
import type { ItemData } from "#types/item";

// Composter components moved to number providers in 26.3-snapshot-3;
// cooking fuel followed in 26.3-snapshot-4.
const COMPOSTER_DATA_VERSION = 5001;
const COOKING_FUEL_DATA_VERSION = 5003;

export const contextIntModule: FeatureModule<ItemData> = {
  id: "item.context-int",
  group: "item",
  properties: [],
  requires: ["item.registry", "shared.tag-ids"],
  classes: [
    { key: "items", names: ["net/minecraft/world/item/Items"] },
    {
      key: "contextIntProviders",
      names: [
        "net/minecraft/world/level/storage/loot/providers/number/ints/ContextIntProviders",
        "net/minecraft/world/level/storage/loot/providers/number/NumberProviders",
      ],
      minDataVersion: COMPOSTER_DATA_VERSION,
    },
    {
      key: "composterBlock",
      names: ["net/minecraft/world/level/block/ComposterBlock"],
      maxDataVersion: COMPOSTER_DATA_VERSION - 1,
    },
    {
      key: "fuelValues",
      names: ["net/minecraft/world/level/block/entity/FuelValues"],
      maxDataVersion: COOKING_FUEL_DATA_VERSION - 1,
    },
  ],
  create(ctx) {
    const sources = {
      contextIntProviders: ctx.source("contextIntProviders"),
      composterBlock: ctx.source("composterBlock"),
      fuelValues: ctx.source("fuelValues"),
      itemFields: ctx.data<ItemRegistryData>("item.registry").fields,
      blockFields: ctx.data<ItemRegistryData>("item.registry").blockFields,
      itemTags: ctx.data<TagIdData>("shared.tag-ids").ids.items,
      zip: ctx.zip,
    };
    if (!sources.contextIntProviders && !sources.composterBlock && !sources.fuelValues) {
      throw new UnsupportedFeature("no compost/cooking data source found");
    }
    return { data: parseContextIntData(sources) };
  },
};

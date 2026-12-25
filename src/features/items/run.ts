import { formatCount, printStep } from "#core/log";
import type { FeatureModule } from "#core/pipeline/module";
import { itemModules, extractItemRows } from "#features/items/extract";
import { ITEM_FIELD_ORDER, ITEM_PROPERTIES } from "#features/items/properties";
import type { ItemEvalState } from "#features/items/types";
import { dyeColorModule } from "#features/shared/dye-colors";
import { tagIdModule } from "#features/shared/tag-ids";
import { weatheringPrefixModule } from "#features/shared/weathering-prefixes";
import type { ExtractOptions, ExtractResult } from "#types/extract";
import type { ItemData } from "#types/item";

import { createRowDomain, runExtract, writeExtractOutput } from "../../extract-core.ts";

const itemRunModules = [
  dyeColorModule,
  weatheringPrefixModule,
  tagIdModule,
  ...itemModules,
] as FeatureModule<ItemData>[];

export const itemDomain = createRowDomain<ItemData, ItemEvalState, "items">({
  target: "items",
  title: "Minecraft Items",
  label: "items",
  modules: itemRunModules,
  registryModule: "item.registry",
  fieldOrder: ITEM_FIELD_ORDER,
  propertyTable: ITEM_PROPERTIES,
  extractRows: extractItemRows,
});

export async function extractItems(options: ExtractOptions = {}): Promise<ExtractResult<ItemData>> {
  const result = await runExtract([itemDomain], ["items"], options);
  const items = result.data.items;
  if (!options.listFeatures) {
    printStep("result", `${formatCount(items.length)} items · ${result.features.length} features`);
    writeExtractOutput(options, items, result.version);
  }
  return {
    version: result.version,
    data: items,
    features: result.features,
    skipped: result.skipped,
  };
}

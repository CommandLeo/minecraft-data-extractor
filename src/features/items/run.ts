import { configureLogFromOptions, formatCount, printSection, printStep } from "#core/log";
import { writeOutput } from "#core/output";
import type { FeatureModule } from "#core/pipeline/module";
import { featureList, runPipeline } from "#core/pipeline/runner";
import { itemModules, extractItemRows } from "#features/items/extract";
import { ITEM_FIELD_ORDER, ITEM_PROPERTIES } from "#features/items/properties";
import type { ItemEvalState } from "#features/items/types";
import { dyeColorModule } from "#features/shared/dye-colors";
import { tagIdModule } from "#features/shared/tag-ids";
import { weatheringPrefixModule } from "#features/shared/weathering-prefixes";
import type { ExtractOptions, ExtractResult } from "#types/extract";
import type { ItemData } from "#types/item";

export const itemRunModules = [
  dyeColorModule,
  weatheringPrefixModule,
  tagIdModule,
  ...itemModules,
] as FeatureModule<ItemData>[];

export async function extractItems(options: ExtractOptions = {}): Promise<ExtractResult<ItemData>> {
  configureLogFromOptions(options);
  if (options.listFeatures) {
    return { ...featureList(itemRunModules), data: [] };
  }

  const result = await runPipeline<ItemData, ItemEvalState>({
    title: "Minecraft Items",
    modules: itemRunModules,
    selection: { only: options.only, enable: options.enable, disable: options.disable },
    version: options.version,
    cacheDir: options.cacheDir,
    lang: options.lang,
    namespacedIds: options.namespacedIds,
    baseFields: ["id", "name"],
    registryModule: "item.registry",
    fieldOrder: ITEM_FIELD_ORDER,
    propertyTable: ITEM_PROPERTIES,
    extract: (ctx, impls) => extractItemRows(ctx, impls),
  });

  const items = result.rows as ItemData[];
  printStep("result", `${formatCount(items.length)} items · ${result.enabled.size} features`);

  if (options.outputPath) {
    const file = writeOutput(options.outputPath, items, result.version);
    printSection("Output");
    printStep("file", file);
  }
  return {
    version: result.version,
    data: items,
    features: [...result.enabled],
    skipped: Object.fromEntries(result.skipped),
  };
}

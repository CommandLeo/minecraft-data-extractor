import { configureLogFromOptions, formatCount, printSection, printStep } from "#core/log";
import { writeOutput } from "#core/output";
import type { FeatureModule } from "#core/pipeline/module";
import { featureList, runPipeline } from "#core/pipeline/runner";
import { extractPotionRows, potionModules } from "#features/potions/extract";
import { POTION_FIELD_ORDER, POTION_PROPERTIES } from "#features/potions/properties";
import type { PotionRowState } from "#features/potions/types";
import { mobEffectModule } from "#features/shared/mob-effects";
import type { ExtractOptions, ExtractResult } from "#types/extract";
import type { PotionData } from "#types/potion";

const potionRunModules = [mobEffectModule, ...potionModules] as FeatureModule<PotionData>[];

export async function extractPotions(options: ExtractOptions = {}): Promise<ExtractResult<PotionData>> {
  configureLogFromOptions(options);
  if (options.listFeatures) {
    return { ...featureList(potionRunModules), data: [] };
  }

  const result = await runPipeline<PotionData, PotionRowState>({
    title: "Minecraft Potions",
    modules: potionRunModules,
    selection: { only: options.only, enable: options.enable, disable: options.disable },
    version: options.version,
    cacheDir: options.cacheDir,
    lang: options.lang,
    namespacedIds: options.namespacedIds,
    baseFields: ["id", "name"],
    registryModule: "potion.registry",
    fieldOrder: POTION_FIELD_ORDER,
    propertyTable: POTION_PROPERTIES,
    extract: (ctx, impls) => extractPotionRows(ctx, impls),
  });

  const potions = result.rows as PotionData[];
  printStep("result", `${formatCount(potions.length)} potions · ${result.enabled.size} features`);

  if (options.outputPath) {
    const file = writeOutput(options.outputPath, potions, result.version);
    printSection("Output");
    printStep("file", file);
  }
  return {
    version: result.version,
    data: potions,
    features: [...result.enabled],
    skipped: Object.fromEntries(result.skipped),
  };
}

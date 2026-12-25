import { formatCount, printStep } from "#core/log";
import type { FeatureModule } from "#core/pipeline/module";
import { extractPotionRows, potionModules } from "#features/potions/extract";
import { POTION_FIELD_ORDER, POTION_PROPERTIES } from "#features/potions/properties";
import type { PotionRowState } from "#features/potions/types";
import { mobEffectModule } from "#features/shared/mob-effects";
import type { ExtractOptions, ExtractResult } from "#types/extract";
import type { PotionData } from "#types/potion";

import { createRowDomain, runExtract, writeExtractOutput } from "../../extract-core.ts";

const potionRunModules = [mobEffectModule, ...potionModules] as FeatureModule<PotionData>[];

export const potionDomain = createRowDomain<PotionData, PotionRowState, "potions">({
  target: "potions",
  title: "Minecraft Potions",
  label: "potions",
  modules: potionRunModules,
  registryModule: "potion.registry",
  fieldOrder: POTION_FIELD_ORDER,
  propertyTable: POTION_PROPERTIES,
  extractRows: extractPotionRows,
});

export async function extractPotions(options: ExtractOptions = {}): Promise<ExtractResult<PotionData>> {
  const result = await runExtract([potionDomain], ["potions"], options);
  const potions = result.data.potions;
  if (!options.listFeatures) {
    printStep("result", `${formatCount(potions.length)} potions · ${result.features.length} features`);
    writeExtractOutput(options, potions, result.version);
  }
  return {
    version: result.version,
    data: potions,
    features: result.features,
    skipped: result.skipped,
  };
}

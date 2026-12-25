import { formatCount, printStep } from "#core/log";
import type { FeatureModule } from "#core/pipeline/module";
import { effectModules, extractEffectRows } from "#features/effects/extract";
import { EFFECT_FIELD_ORDER, EFFECT_PROPERTIES } from "#features/effects/properties";
import type { EffectRowState } from "#features/effects/types";
import { mobEffectModule } from "#features/shared/mob-effects";
import type { EffectData } from "#types/effect";
import type { ExtractOptions, ExtractResult } from "#types/extract";

import { createRowDomain, runExtract, writeExtractOutput } from "../../extract-core.ts";

const effectRunModules = [mobEffectModule, ...effectModules] as FeatureModule<EffectData>[];

export const effectDomain = createRowDomain<EffectData, EffectRowState, "effects">({
  target: "effects",
  title: "Minecraft Effects",
  label: "effects",
  modules: effectRunModules,
  registryModule: "effect.registry",
  fieldOrder: EFFECT_FIELD_ORDER,
  propertyTable: EFFECT_PROPERTIES,
  extractRows: extractEffectRows,
});

export async function extractEffects(options: ExtractOptions = {}): Promise<ExtractResult<EffectData>> {
  const result = await runExtract([effectDomain], ["effects"], options);
  const effects = result.data.effects;
  if (!options.listFeatures) {
    printStep("result", `${formatCount(effects.length)} effects · ${result.features.length} features`);
    writeExtractOutput(options, effects, result.version);
  }
  return {
    version: result.version,
    data: effects,
    features: result.features,
    skipped: result.skipped,
  };
}

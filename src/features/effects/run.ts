import { configureLogFromOptions, formatCount, printSection, printStep } from "#core/log";
import { writeOutput } from "#core/output";
import type { FeatureModule } from "#core/pipeline/module";
import { featureList, runPipeline } from "#core/pipeline/runner";
import { effectModules, extractEffectRows } from "#features/effects/extract";
import { EFFECT_FIELD_ORDER, EFFECT_PROPERTIES } from "#features/effects/properties";
import type { EffectRowState } from "#features/effects/types";
import { mobEffectModule } from "#features/shared/mob-effects";
import type { EffectData } from "#types/effect";
import type { ExtractOptions, ExtractResult } from "#types/extract";

const effectRunModules = [mobEffectModule, ...effectModules] as FeatureModule<EffectData>[];

export async function extractEffects(options: ExtractOptions = {}): Promise<ExtractResult<EffectData>> {
  configureLogFromOptions(options);
  if (options.listFeatures) {
    return { ...featureList(effectRunModules), data: [] };
  }

  const result = await runPipeline<EffectData, EffectRowState>({
    title: "Minecraft Effects",
    modules: effectRunModules,
    selection: { only: options.only, enable: options.enable, disable: options.disable },
    version: options.version,
    cacheDir: options.cacheDir,
    lang: options.lang,
    namespacedIds: options.namespacedIds,
    baseFields: ["id", "name"],
    registryModule: "effect.registry",
    fieldOrder: EFFECT_FIELD_ORDER,
    propertyTable: EFFECT_PROPERTIES,
    extract: (ctx, impls) => extractEffectRows(ctx, impls),
  });

  const effects = result.rows as EffectData[];
  printStep("result", `${formatCount(effects.length)} effects · ${result.enabled.size} features`);

  if (options.outputPath) {
    const file = writeOutput(options.outputPath, effects, result.version);
    printSection("Output");
    printStep("file", file);
  }
  return {
    version: result.version,
    data: effects,
    features: [...result.enabled],
    skipped: Object.fromEntries(result.skipped),
  };
}

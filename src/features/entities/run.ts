import { configureLogFromOptions, formatCount, printSection, printStep } from "#core/log";
import { writeOutput } from "#core/output";
import type { FeatureModule } from "#core/pipeline/module";
import { featureList, runPipeline } from "#core/pipeline/runner";
import { entityModules, extractEntityRows } from "#features/entities/extract";
import { ENTITY_FIELD_ORDER, ENTITY_PROPERTIES } from "#features/entities/properties";
import type { EntityRowState } from "#features/entities/types";
import { entityClassModule } from "#features/shared/entity-classes";
import { entityTagModule } from "#features/shared/entity-tags";
import { tagIdModule } from "#features/shared/tag-ids";
import type { EntityData } from "#types/entity";
import type { ExtractOptions, ExtractResult } from "#types/extract";

export const entityRunModules = [
  entityClassModule,
  entityTagModule,
  tagIdModule,
  ...entityModules,
] as FeatureModule<EntityData>[];

export async function extractEntities(options: ExtractOptions = {}): Promise<ExtractResult<EntityData>> {
  configureLogFromOptions(options);
  if (options.listFeatures) {
    return { ...featureList(entityRunModules), data: [] };
  }

  const result = await runPipeline<EntityData, EntityRowState>({
    title: "Minecraft Entities",
    modules: entityRunModules,
    selection: { only: options.only, enable: options.enable, disable: options.disable },
    version: options.version,
    cacheDir: options.cacheDir,
    lang: options.lang,
    namespacedIds: options.namespacedIds,
    baseFields: ["id", "name"],
    registryModule: "entity.registry",
    fieldOrder: ENTITY_FIELD_ORDER,
    propertyTable: ENTITY_PROPERTIES,
    extract: (ctx, impls) => extractEntityRows(ctx, impls),
  });

  const entities = result.rows as EntityData[];
  printStep("result", `${formatCount(entities.length)} entities · ${result.enabled.size} features`);

  if (options.outputPath) {
    const file = writeOutput(options.outputPath, entities, result.version);
    printSection("Output");
    printStep("file", file);
  }
  return {
    version: result.version,
    data: entities,
    features: [...result.enabled],
    skipped: Object.fromEntries(result.skipped),
  };
}

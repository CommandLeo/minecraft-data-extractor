import { formatCount, printStep } from "#core/log";
import type { FeatureModule } from "#core/pipeline/module";
import { entityModules, extractEntityRows } from "#features/entities/extract";
import { ENTITY_FIELD_ORDER, ENTITY_PROPERTIES } from "#features/entities/properties";
import type { EntityRowState } from "#features/entities/types";
import { entityClassModule } from "#features/shared/entity-classes";
import { entityTagModule } from "#features/shared/entity-tags";
import { tagIdModule } from "#features/shared/tag-ids";
import type { EntityData } from "#types/entity";
import type { ExtractOptions, ExtractResult } from "#types/extract";

import { createRowDomain, runExtract, writeExtractOutput } from "../../extract-core.ts";

const entityRunModules = [
  entityClassModule,
  entityTagModule,
  tagIdModule,
  ...entityModules,
] as FeatureModule<EntityData>[];

export const entityDomain = createRowDomain<EntityData, EntityRowState, "entities">({
  target: "entities",
  title: "Minecraft Entities",
  label: "entities",
  modules: entityRunModules,
  registryModule: "entity.registry",
  fieldOrder: ENTITY_FIELD_ORDER,
  propertyTable: ENTITY_PROPERTIES,
  extractRows: extractEntityRows,
});

export async function extractEntities(options: ExtractOptions = {}): Promise<ExtractResult<EntityData>> {
  const result = await runExtract([entityDomain], ["entities"], options);
  const entities = result.data.entities;
  if (!options.listFeatures) {
    printStep("result", `${formatCount(entities.length)} entities · ${result.features.length} features`);
    writeExtractOutput(options, entities, result.version);
  }
  return {
    version: result.version,
    data: entities,
    features: result.features,
    skipped: result.skipped,
  };
}

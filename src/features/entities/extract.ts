import { formatCount, printDetail, printWarning } from "#core/log";
import type { ModuleContext, ModuleImpl } from "#core/pipeline/module";
import type { TagIdData } from "#features/shared/tag-ids";
import type { EntityData } from "#types/entity";

import { entityAttributesModule } from "./modules/attributes.ts";
import { entityBehaviorModule } from "./modules/behavior.ts";
import { entityExperienceModule } from "./modules/experience.ts";
import { entityFlagsModule } from "./modules/flags.ts";
import { entityHealthModule } from "./modules/health.ts";
import { entityRegistryModule } from "./modules/registry.ts";
import { entityTraitsModule } from "./modules/traits.ts";
import { entityVariantsModule } from "./modules/variants.ts";
import { parseEntityTypes, resolveEntityDisplayName, resolveEntityInternalName } from "./registry.ts";
import type { EntityCandidate, EntityRegistryData, EntityRowState } from "./types.ts";

export const entityModules: import("#core/pipeline/module").FeatureModule<EntityData>[] = [
  entityRegistryModule,
  entityAttributesModule,
  entityFlagsModule,
  entityBehaviorModule,
  entityHealthModule,
  entityTraitsModule,
  entityExperienceModule,
  entityVariantsModule,
];

export function extractEntityRows(
  ctx: ModuleContext,
  impls: Map<string, ModuleImpl<EntityData, EntityRowState>>,
): EntityData[] {
  const source = ctx.source("entityTypes");
  if (!source) throw new Error("EntityTypes.java was not decompiled");

  const { hierarchy, entityIds } = ctx.data<EntityRegistryData>("entity.registry");
  const tagIds = ctx.data<TagIdData>("shared.tag-ids").ids.blocks;
  const implList = [...impls.values()];
  const types = parseEntityTypes(source, entityIds, tagIds);
  if (types.length === 0) throw new Error("No entity registrations found in EntityTypes.java");
  const candidates: EntityCandidate[] = types.map(type => ({
    ...type,
    internalClass: resolveEntityInternalName(hierarchy, ctx.zip, type.implClass),
  }));

  const missing = candidates.filter(candidate => candidate.internalClass === null);
  if (missing.length > 0) {
    printWarning(`missing entity classes: ${missing.map(candidate => candidate.implClass).join(", ")}`);
  }

  const entities: EntityData[] = [];
  printDetail(`extracting ${formatCount(candidates.length)} entities`, 2);
  const progress = ctx.progress(candidates.length, "entities");
  try {
    for (const candidate of candidates) {
      progress.update(entities.length, candidate.id);
      const row: EntityData = {
        id: `minecraft:${candidate.id}`,
        name: resolveEntityDisplayName(candidate.id, ctx.lang),
      };

      const state: EntityRowState = { candidate };
      for (const impl of implList) impl.apply?.(row, ctx, state);
      entities.push(row);
      progress.update(entities.length, candidate.id);
    }
    progress.done();
  } finally {
    progress.close();
  }

  return entities.toSorted((a, b) => a.id.localeCompare(b.id));
}

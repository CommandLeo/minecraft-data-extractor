import { getClassHierarchy } from "#core/classfile";
import { UnsupportedFeature, type FeatureModule } from "#core/pipeline/module";
import { parseEntityTypeIds } from "#features/entities/parsers/entity-ids";
import { entityRegistryClassRefs } from "#features/entities/registry";
import type { EntityRegistryData } from "#features/entities/types";
import { parseEntityTypeFieldIds } from "#features/shared/id-constants";
import type { EntityData } from "#types/entity";

export const entityRegistryModule: FeatureModule<EntityData> = {
  id: "entity.registry",
  group: "entity",
  implicit: true,
  properties: ["id", "name", "mobCategory", "width", "height", "eyeHeight"],
  requires: ["shared.tag-ids"],
  classes: entityRegistryClassRefs(),
  create(ctx) {
    const entityIds = parseEntityTypeIds(ctx.source("entityTypeIds"));
    if (entityIds.size === 0) throw new UnsupportedFeature("entity id constants were not found");
    const fieldIds = parseEntityTypeFieldIds(ctx.source("entityTypes"), entityIds);
    const data: EntityRegistryData = {
      hierarchy: getClassHierarchy(ctx.zip, "net/minecraft/world/entity/"),
      entityIds,
      fieldIds,
    };
    return {
      data,
      apply(row, _ctx, { candidate }) {
        row.mobCategory = candidate.category;
        row.width = candidate.width;
        row.height = candidate.height;
        row.eyeHeight = candidate.eyeHeight;
      },
    };
  },
};

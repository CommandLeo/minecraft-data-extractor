import type { FeatureModule } from "#core/pipeline/module";
import { loadRawTags, resolveTag } from "#core/tags";
import type { EntityModuleImpl, EntityRegistryData } from "#features/entities/types";
import type { EntityData } from "#types/entity";

const LIVING_ENTITY = "net/minecraft/world/entity/LivingEntity";
const CONTAINER = "net/minecraft/world/Container";
const BLOCK_TAG_DIRECTORIES = ["data/minecraft/tags/block/", "data/minecraft/tags/blocks/"];

export const entityFlagsModule: FeatureModule<EntityData> = {
  id: "entity.flags",
  group: "entity",
  properties: ["fireImmune", "summonable", "savedOnReload", "living", "hasContainer", "hazardImmunities"],
  requires: ["entity.registry"],
  create(ctx) {
    const { hierarchy } = ctx.data<EntityRegistryData>("entity.registry");
    const rawTags = loadRawTags(ctx.zip, BLOCK_TAG_DIRECTORIES);

    const impl: EntityModuleImpl = {
      apply(row, _ctx, { candidate }) {
        row.fireImmune = candidate.fireImmune;
        row.summonable = candidate.summonable;
        row.savedOnReload = candidate.savedOnReload;
        row.living = candidate.internalClass !== null && hierarchy.extendsClass(candidate.internalClass, LIVING_ENTITY);
        row.hasContainer =
          candidate.internalClass !== null && hierarchy.implementsInterface(candidate.internalClass, CONTAINER);

        const hazards = new Set<string>();
        for (const tag of candidate.hazardTags) {
          for (const block of resolveTag(rawTags, `minecraft:${tag}`)) hazards.add(block);
        }
        if (hazards.size > 0) row.hazardImmunities = [...hazards].toSorted();
      },
    };
    return impl;
  },
};

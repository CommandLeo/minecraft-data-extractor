import { rangeSet } from "#core/number-set";
import type { FeatureModule } from "#core/pipeline/module";
import { hasAnimalXp, parseDeathXp, parseXpReward } from "#features/entities/parsers/experience";
import { createSizeFamilyResolver } from "#features/entities/parsers/size-families";
import type { EntityModuleImpl, EntityRegistryData } from "#features/entities/types";
import { createEntitySource } from "#features/shared/entity-classes";
import type { EntityData, XpDropValue } from "#types/entity";

const LIVING_ENTITY = "net/minecraft/world/entity/LivingEntity";

export const entityExperienceModule: FeatureModule<EntityData> = {
  id: "entity.experience",
  group: "entity",
  properties: ["xpDrop"],
  requires: ["entity.registry", "shared.entity-classes"],
  create(ctx) {
    const { hierarchy } = ctx.data<EntityRegistryData>("entity.registry");
    const sourceOf = createEntitySource(ctx);
    const sizeFamily = createSizeFamilyResolver(hierarchy, sourceOf);

    const impl: EntityModuleImpl = {
      apply(row, _ctx, { candidate }) {
        const internal = candidate.internalClass;
        if (!internal || !hierarchy.extendsClass(internal, LIVING_ENTITY)) return;
        if (candidate.id === "player") return;

        const family = sizeFamily(internal);
        if (family?.xp) {
          const values: { [condition: string]: XpDropValue } = {};
          for (const [index, size] of family.sizes.entries()) values[`size=${size}`] = family.xp[index]!;
          row.xpDrop = values;
          return;
        }

        for (let current: string | null = internal; current; current = hierarchy.superClass(current)) {
          const source = sourceOf(current);
          if (source && hasAnimalXp(source)) {
            row.xpDrop = rangeSet([1, 3]);
            return;
          }
        }

        for (let current: string | null = internal; current; current = hierarchy.superClass(current)) {
          const source = sourceOf(current);
          const value = source ? parseXpReward(source) : null;
          if (value !== null) {
            row.xpDrop = value;
            return;
          }
          const deathValue = source ? parseDeathXp(source) : null;
          if (deathValue !== null) {
            row.xpDrop = deathValue;
            return;
          }
        }

        row.xpDrop = 0;
      },
    };
    return impl;
  },
};

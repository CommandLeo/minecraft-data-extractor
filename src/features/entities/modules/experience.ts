import { rangeSet } from "#core/number-set";
import type { FeatureModule } from "#core/pipeline/module";
import { hasAnimalXp, parseXpReward } from "#features/entities/parsers/experience";
import type { EntityModuleImpl, EntityRegistryData } from "#features/entities/types";
import { createEntitySource } from "#features/shared/entity-classes";
import type { EntityData, XpDropValue } from "#types/entity";

const LIVING_ENTITY = "net/minecraft/world/entity/LivingEntity";
const SIZE_XP: Record<string, { sizes: number[]; xp: (size: number) => XpDropValue }> = {
  slime: { sizes: [1, 2, 4], xp: size => size },
  magma_cube: { sizes: [1, 2, 4], xp: size => size },
  sulfur_cube: { sizes: [1, 2], xp: size => (size === 1 ? 0 : rangeSet([1, 2])) },
};

export const entityExperienceModule: FeatureModule<EntityData> = {
  id: "entity.experience",
  group: "entity",
  properties: ["xpDrop"],
  requires: ["entity.registry", "shared.entity-classes"],
  create(ctx) {
    const { hierarchy } = ctx.data<EntityRegistryData>("entity.registry");
    const sourceOf = createEntitySource(ctx);

    const impl: EntityModuleImpl = {
      apply(row, _ctx, { candidate }) {
        const internal = candidate.internalClass;
        if (!internal || !hierarchy.extendsClass(internal, LIVING_ENTITY)) return;
        if (candidate.id === "player") return;

        const family = SIZE_XP[candidate.id];
        if (family) {
          const values: { [condition: string]: XpDropValue } = {};
          for (const size of family.sizes) values[`size=${size}`] = family.xp(size);
          row.xpDrop = values;
          return;
        }

        if (candidate.id === "ender_dragon") {
          row.xpDrop = 12000;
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
        }

        row.xpDrop = 0;
      },
    };
    return impl;
  },
};

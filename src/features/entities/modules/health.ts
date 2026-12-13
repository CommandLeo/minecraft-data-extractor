import { rangeSet } from "#core/number-set";
import type { FeatureModule } from "#core/pipeline/module";
import {
  hasRandomizedHealth,
  parseDefaultAttributes,
  parseGeneratedHealthRange,
  parseMaxHealth,
} from "#features/entities/parsers/health";
import { findMethodOwner } from "#features/entities/registry";
import type { EntityCandidate, EntityModuleImpl, EntityRegistryData } from "#features/entities/types";
import { createEntitySource } from "#features/shared/entity-classes";
import type { EntityData, HealthValue } from "#types/entity";

const LIVING_ENTITY = "net/minecraft/world/entity/LivingEntity";

export const entityHealthModule: FeatureModule<EntityData> = {
  id: "entity.health",
  group: "entity",
  properties: ["maxHealth"],
  requires: ["entity.registry", "shared.entity-classes"],
  create(ctx) {
    const { hierarchy, fieldIds } = ctx.data<EntityRegistryData>("entity.registry");
    const defaultAttributes = ctx.source("defaultAttributes");
    const entries = defaultAttributes ? parseDefaultAttributes(defaultAttributes, fieldIds) : new Map();
    const cache = new Map<string, HealthValue | undefined>();
    const randomized = new Map<string, HealthValue | null>();
    const maxHealth = new Map<string, number | null>();

    const sourceOf = createEntitySource(ctx);

    const randomHealth = (internalName: string): HealthValue | null => {
      if (randomized.has(internalName)) return randomized.get(internalName) ?? null;
      let result: HealthValue | null = null;
      for (let current: string | null = internalName; current; current = hierarchy.superClass(current)) {
        const source = sourceOf(current);
        if (!source || !hasRandomizedHealth(source)) continue;
        const owner = findMethodOwner(hierarchy, internalName, "generateMaxHealth");
        const ownerSource = owner ? sourceOf(owner) : null;
        const range = ownerSource ? parseGeneratedHealthRange(ownerSource) : null;
        if (range) result = rangeSet(range);
        break;
      }
      randomized.set(internalName, result);
      return result;
    };

    const readMaxHealth = (internalName: string, methodName: string): number | null => {
      const key = `${internalName}:${methodName}`;
      if (!maxHealth.has(key)) {
        const source = sourceOf(internalName);
        maxHealth.set(key, source ? parseMaxHealth(source, methodName) : null);
      }
      return maxHealth.get(key) ?? null;
    };

    const computeHealth = (candidate: EntityCandidate): HealthValue | undefined => {
      const internal = candidate.internalClass;
      if (!internal || !hierarchy.extendsClass(internal, LIVING_ENTITY)) return undefined;

      // The horse family rolls its health from generateMaxHealth on spawn.
      const randomizedHealth = randomHealth(internal);
      if (randomizedHealth !== null) return randomizedHealth;

      const entry = entries.get(candidate.id);
      if (entry) {
        const entryClass = hierarchy.internalName(entry.className);
        const owner = entryClass ? findMethodOwner(hierarchy, entryClass, entry.methodName) : null;
        const health = owner ? readMaxHealth(owner, entry.methodName) : null;
        return health ?? 20;
      }

      // Older layouts keep createAttributes() on the entity class instead of DefaultAttributes.
      for (let current: string | null = internal; current; current = hierarchy.superClass(current)) {
        const health = readMaxHealth(current, "createAttributes");
        if (health !== null) return health;
      }
      return 20;
    };

    const healthFor = (candidate: EntityCandidate): HealthValue | undefined => {
      if (cache.has(candidate.id)) return cache.get(candidate.id);
      const value = computeHealth(candidate);
      cache.set(candidate.id, value);
      return value;
    };

    const impl: EntityModuleImpl = {
      apply(row, _ctx, { candidate }) {
        const health = healthFor(candidate);
        if (health !== undefined) row.maxHealth = health;
      },
    };
    return impl;
  },
};

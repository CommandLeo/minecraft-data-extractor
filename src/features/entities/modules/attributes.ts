import type { FeatureModule } from "#core/pipeline/module";
import {
  parseAttributeDefaults,
  parseAttributeFactory,
  type AttributeFactory,
} from "#features/entities/parsers/attributes";
import { parseDefaultAttributes } from "#features/entities/parsers/health";
import { findMethodOwner } from "#features/entities/registry";
import type { EntityCandidate, EntityModuleImpl, EntityRegistryData } from "#features/entities/types";
import { createEntitySource } from "#features/shared/entity-classes";
import type { EntityData } from "#types/entity";

const LIVING_ENTITY = "net/minecraft/world/entity/LivingEntity";
const FALLBACK_DEFAULTS = new Map([
  ["MAX_HEALTH", 20],
  ["ARMOR", 0],
  ["ATTACK_DAMAGE", 2],
  ["ATTACK_KNOCKBACK", 0],
  ["STEP_HEIGHT", 0.6],
]);

export const entityAttributesModule: FeatureModule<EntityData> = {
  id: "entity.attributes",
  group: "entity",
  properties: [
    "baseArmor",
    "baseAttackDamage",
    "baseAttackKnockback",
    "stepHeight",
    "baseMovementSpeed",
    "baseFollowRange",
    "baseKnockbackResistance",
    "baseJumpStrength",
    "baseFlyingSpeed",
    "baseSafeFallDistance",
  ],
  requires: ["entity.registry", "shared.entity-classes"],
  create(ctx) {
    const { hierarchy, fieldIds } = ctx.data<EntityRegistryData>("entity.registry");
    const defaultsSource = ctx.source("attributes");
    const defaults = new Map([...FALLBACK_DEFAULTS, ...(defaultsSource ? parseAttributeDefaults(defaultsSource) : [])]);
    const entries = parseDefaultAttributes(ctx.source("defaultAttributes") ?? "", fieldIds);
    const cache = new Map<string, Map<string, number>>();
    const factories = new Map<string, AttributeFactory | null>();
    const sourceOf = createEntitySource(ctx);

    const resolve = (className: string, methodName: string): Map<string, number> => {
      const key = `${className}:${methodName}`;
      const cached = cache.get(key);
      if (cached) return cached;

      const source = sourceOf(className);
      if (!source) return new Map();
      let factory = factories.get(key);
      if (factory === undefined) {
        factory = parseAttributeFactory(source, methodName);
        factories.set(key, factory);
      }
      if (!factory) return new Map();

      let result = new Map<string, number>();
      if (factory.baseObject && factory.baseObject !== "AttributeSupplier") {
        const baseClass = hierarchy.internalName(factory.baseObject);
        if (baseClass) result = new Map(resolve(baseClass, factory.baseName));
      } else if (!factory.baseObject && factory.baseName) {
        for (let current: string | null = className; current; current = hierarchy.superClass(current)) {
          if (hierarchy.methodNames(current)?.has(factory.baseName)) {
            result = new Map(resolve(current, factory.baseName));
            break;
          }
        }
      }

      for (const add of factory.adds) {
        const value = add.value ?? defaults.get(add.attribute);
        if (value !== undefined) result.set(add.attribute, value);
      }

      cache.set(key, result);
      return result;
    };

    const attributesFor = (candidate: EntityCandidate): Map<string, number> | null => {
      const internal = candidate.internalClass;
      if (!internal || !hierarchy.extendsClass(internal, LIVING_ENTITY)) return null;

      const entry = entries.get(candidate.id);
      if (entry) {
        const entryClass = hierarchy.internalName(entry.className);
        const owner = entryClass ? findMethodOwner(hierarchy, entryClass, entry.methodName) : null;
        if (owner) return resolve(owner, entry.methodName);
      }

      for (let current: string | null = internal; current; current = hierarchy.superClass(current)) {
        if (hierarchy.methodNames(current)?.has("createAttributes")) {
          return resolve(current, "createAttributes");
        }
      }
      return null;
    };

    const impl: EntityModuleImpl = {
      apply(row, _ctx, { candidate }) {
        const attributes = attributesFor(candidate);
        if (!attributes) return;
        const armor = attributes.get("ARMOR");
        const attack = attributes.get("ATTACK_DAMAGE");
        const knockback = attributes.get("ATTACK_KNOCKBACK");
        const step = attributes.get("STEP_HEIGHT");
        const movementSpeed = attributes.get("MOVEMENT_SPEED");
        const followRange = attributes.get("FOLLOW_RANGE");
        const knockbackResistance = attributes.get("KNOCKBACK_RESISTANCE");
        const jumpStrength = attributes.get("JUMP_STRENGTH");
        const flyingSpeed = attributes.get("FLYING_SPEED");
        const safeFallDistance = attributes.get("SAFE_FALL_DISTANCE");
        if (armor !== undefined) row.baseArmor = armor;
        if (attack !== undefined) row.baseAttackDamage = attack;
        if (knockback !== undefined) row.baseAttackKnockback = knockback;
        if (step !== undefined) row.stepHeight = step;
        if (movementSpeed !== undefined) row.baseMovementSpeed = movementSpeed;
        if (followRange !== undefined) row.baseFollowRange = followRange;
        if (knockbackResistance !== undefined) row.baseKnockbackResistance = knockbackResistance;
        if (jumpStrength !== undefined) row.baseJumpStrength = jumpStrength;
        if (flyingSpeed !== undefined) row.baseFlyingSpeed = flyingSpeed;
        if (safeFallDistance !== undefined) row.baseSafeFallDistance = safeFallDistance;
      },
    };
    return impl;
  },
};

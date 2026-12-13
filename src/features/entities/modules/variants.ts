import { rangeSet } from "#core/number-set";
import type { FeatureModule } from "#core/pipeline/module";
import { alwaysReturnsFalse } from "#features/entities/parsers/behavior";
import {
  defaultBabyDimensions,
  parseBabyDimensions,
  parseDimensionVariants,
  type DimensionVariant,
} from "#features/entities/parsers/dimensions";
import { createSizeFamilyResolver, type SizeFamily } from "#features/entities/parsers/size-families";
import { round } from "#features/entities/registry";
import type { Dimensions, EntityCandidate, EntityModuleImpl } from "#features/entities/types";
import type { EntityData } from "#types/entity";
import type { NumberRange } from "#types/value";

import { createEntityModuleContext } from "./context.ts";
import { ridesInBoats } from "./traits.ts";

const LIVING_ENTITY = "net/minecraft/world/entity/LivingEntity";
const LEADER_FIELD = "LEADER_ZOMBIE_BONUS_ID";
/**
 * Leader zombies get the `LEADER_ZOMBIE_BONUS_ID` MAX_HEALTH modifier: ADD_MULTIPLIED_TOTAL with a 1.0-4.0 roll,
 * so the range scales with the entity's base health instead of being a fixed 40-100.
 */
export function leaderHealthRange(baseHealth: number): NumberRange {
  return [baseHealth * 2, baseHealth * 5];
}

export const entityVariantsModule: FeatureModule<EntityData> = {
  id: "entity.variants",
  group: "entity",
  properties: [
    "width",
    "height",
    "eyeHeight",
    "maxHealth",
    "baseArmor",
    "baseAttackDamage",
    "ridesInBoats",
    "rideable",
    "saddleable",
    "shearable",
  ],
  requires: [
    "entity.registry",
    "entity.health",
    "entity.traits",
    "entity.behavior",
    "shared.entity-classes",
    "shared.entity-tags",
  ],
  create(ctx) {
    const { hierarchy, tags, sourceOf, living, pushable } = createEntityModuleContext(ctx);
    const babyCache = new Map<string, Dimensions | null>();

    const babyDimensions = (candidate: EntityCandidate): Dimensions | null => {
      if (babyCache.has(candidate.id)) return babyCache.get(candidate.id) ?? null;
      const internal = candidate.internalClass;
      if (!internal || !hierarchy.hasField(internal, "DATA_BABY_ID") || !canBeBaby(internal)) {
        babyCache.set(candidate.id, null);
        return null;
      }

      const base = candidate;
      for (let current: string | null = internal; current; current = hierarchy.superClass(current)) {
        const source = sourceOf(current);
        const dimensions = source ? parseBabyDimensions(source, base) : null;
        if (dimensions) {
          babyCache.set(candidate.id, dimensions);
          return dimensions;
        }
      }

      const fallback = defaultBabyDimensions(base);
      babyCache.set(candidate.id, fallback);
      return fallback;
    };

    const canBeBaby = (internal: string): boolean => {
      for (let current: string | null = internal; current; current = hierarchy.superClass(current)) {
        if (!hierarchy.methodNames(current)?.has("canBeABaby")) continue;
        const source = sourceOf(current);
        return !(source && alwaysReturnsFalse(source, "canBeABaby"));
      }
      return true;
    };

    const variantCache = new Map<string, DimensionVariant | null>();
    const dimensionVariant = (internal: string): DimensionVariant | null => {
      if (variantCache.has(internal)) return variantCache.get(internal) ?? null;
      let variant: DimensionVariant | null = null;
      for (
        let current: string | null = internal;
        current && current !== LIVING_ENTITY;
        current = hierarchy.superClass(current)
      ) {
        if (!hierarchy.methodNames(current)?.has("getDefaultDimensions")) continue;
        const source = sourceOf(current);
        variant = source ? parseDimensionVariants(source) : null;
        break;
      }
      variantCache.set(internal, variant);
      return variant;
    };

    const findSizeFamily = createSizeFamilyResolver(hierarchy, sourceOf);

    const impl: EntityModuleImpl = {
      apply(row, _ctx, { candidate }) {
        const internal = candidate.internalClass;
        const isLiving = living(internal);
        const canPush = pushable(internal);
        const excluded = tags.cannotBePushedOntoBoats.has(row.id);
        const sizeFamily = internal ? findSizeFamily(internal) : null;

        const baby = sizeFamily ? null : babyDimensions(candidate);
        if (baby) {
          applyBaby(row, candidate, baby, isLiving, excluded, canPush);
        }

        if (sizeFamily) {
          applySize(row, candidate, sizeFamily, isLiving, excluded, canPush);
        }

        const scaledVariant = !baby && !sizeFamily && internal ? dimensionVariant(internal) : null;
        if (scaledVariant) {
          row.width = variantValueMap(scaledVariant, candidate.width);
          row.height = variantValueMap(scaledVariant, candidate.height);
          row.eyeHeight = variantValueMap(scaledVariant, candidate.eyeHeight);
        }

        if (internal && hierarchy.hasField(internal, LEADER_FIELD) && typeof row.maxHealth === "number") {
          const baseHealth = row.maxHealth;
          row.maxHealth = {
            "leader=false": baseHealth,
            "leader=true": rangeSet(leaderHealthRange(baseHealth)),
          };
        }
      },
    };
    return impl;
  },
};

function applyBaby(
  row: EntityData,
  candidate: EntityCandidate,
  baby: Dimensions,
  living: boolean,
  excluded: boolean,
  pushable: boolean,
): void {
  if (baby.width !== candidate.width) {
    row.width = { "baby=false": candidate.width, "baby=true": round(baby.width) };
  }
  if (baby.height !== candidate.height) {
    row.height = { "baby=false": candidate.height, "baby=true": round(baby.height) };
  }
  if (baby.eyeHeight !== candidate.eyeHeight) {
    row.eyeHeight = { "baby=false": candidate.eyeHeight, "baby=true": round(baby.eyeHeight) };
  }
  if (row.rideable === true) {
    row.rideable = { "baby=false": true, "baby=true": false };
  }
  if (row.saddleable === true) {
    row.saddleable = { "baby=false": true, "baby=true": false };
  }
  if (row.shearable === true) {
    row.shearable = { "baby=false": true, "baby=true": false };
  }
  const babyBoat = ridesInBoats(living, excluded, baby.width, pushable);
  if (row.ridesInBoats !== babyBoat) {
    row.ridesInBoats = { "baby=false": row.ridesInBoats === true, "baby=true": babyBoat };
  }
}

function applySize(
  row: EntityData,
  candidate: EntityCandidate,
  family: SizeFamily,
  living: boolean,
  excluded: boolean,
  pushable: boolean,
): void {
  const { sizes } = family;
  row.width = sizeMap(sizes, size => round(candidate.width * size));
  row.height = sizeMap(sizes, size => round(candidate.height * size));
  row.eyeHeight = sizeMap(sizes, size => round(candidate.eyeHeight * size));
  if (family.health) row.maxHealth = sizeMap(sizes, (_size, index) => family.health![index]!);
  if (family.armor) row.baseArmor = sizeMap(sizes, (_size, index) => family.armor![index]!);
  if (family.attackDamage) {
    row.baseAttackDamage = sizeMap(sizes, (_size, index) => family.attackDamage![index]!);
  }

  const boat = sizes.map(size => ridesInBoats(living, excluded, candidate.width * size, pushable));
  if (new Set(boat).size > 1) {
    row.ridesInBoats = sizeMap(sizes, size => ridesInBoats(living, excluded, candidate.width * size, pushable));
  }
}

function sizeMap<T>(sizes: number[], value: (size: number, index: number) => T): { [condition: string]: T } {
  const result: { [condition: string]: T } = {};
  for (const [index, size] of sizes.entries()) result[`size=${size}`] = value(size, index);
  return result;
}

export function variantValueMap(variant: DimensionVariant, base: number): { [condition: string]: number } {
  const result: { [condition: string]: number } = {};
  for (const { key, scale } of variant.values) {
    result[`${variant.condition}=${key}`] = round(base * scale);
  }
  return result;
}

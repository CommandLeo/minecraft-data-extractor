import type { FeatureModule } from "#core/pipeline/module";
import {
  alwaysReturnsFalse,
  callsMethod,
  callsWithTrue,
  parseBreatheOverride,
  parseLeashable,
  returnsTrue,
} from "#features/entities/parsers/behavior";
import type { EntityModuleImpl } from "#features/entities/types";
import type { ConditionalValue, EntityData } from "#types/entity";

import { createEntityModuleContext } from "./context.ts";

const LIVING_ENTITY = "net/minecraft/world/entity/LivingEntity";
const MOB = "net/minecraft/world/entity/Mob";
const ENEMY = "net/minecraft/world/entity/monster/Enemy";
const SHEARABLE = "net/minecraft/world/entity/Shearable";

export const entityBehaviorModule: FeatureModule<EntityData> = {
  id: "entity.behavior",
  group: "entity",
  properties: ["shearable", "leashable", "breathesUnderwater", "hurtByWater", "opensDoors", "picksUpItems"],
  requires: ["entity.registry", "shared.entity-classes", "shared.entity-tags"],
  create(ctx) {
    const { hierarchy, tags, sourceOf, living } = createEntityModuleContext(ctx);

    const impl: EntityModuleImpl = {
      apply(row, _ctx, { candidate }) {
        const internal = candidate.internalClass;
        const isLiving = living(internal);
        row.shearable = internal !== null && hierarchy.implementsInterface(internal, SHEARABLE);
        row.leashable = leashable(internal);
        row.breathesUnderwater = breatheUnderwater(internal, row.id);
        row.hurtByWater = internal !== null && hasTrueOverride(internal, "isSensitiveToWater");
        row.opensDoors = internal !== null && callsAbove(internal, "setCanOpenDoors", true);
        row.picksUpItems =
          isLiving &&
          (candidate.id === "player" ||
            (internal !== null &&
              (callsAbove(internal, "setCanPickUpLoot", false) || overridesCanPickUpLoot(internal))));
      },
    };

    function leashable(internal: string | null): ConditionalValue<boolean> {
      if (!internal || !hierarchy.extendsClass(internal, MOB)) return false;

      for (let current: string | null = internal; current && current !== MOB; current = hierarchy.superClass(current)) {
        const source = sourceOf(current);
        const override = source ? parseLeashable(source) : null;
        if (override === true) return true;
        if (override === false) return false;
        if (override === "hasBodyItem") {
          return { "hasBodyItem=false": false, "hasBodyItem=true": true };
        }
        if (override === "enemy") return !hierarchy.implementsInterface(internal, ENEMY);
      }
      return !hierarchy.implementsInterface(internal, ENEMY);
    }

    function breatheUnderwater(internal: string | null, fullId: string): ConditionalValue<boolean> {
      const tagged = tags.canBreatheUnderwater.has(fullId);
      if (!internal) return tagged;

      for (
        let current: string | null = internal;
        current && current !== LIVING_ENTITY;
        current = hierarchy.superClass(current)
      ) {
        const source = sourceOf(current);
        const override = source ? parseBreatheOverride(source, tagged) : null;
        if (override !== null) return override;
      }
      return tagged;
    }

    function overridesCanPickUpLoot(internal: string): boolean {
      for (
        let current: string | null = internal;
        current && current !== MOB && current !== LIVING_ENTITY;
        current = hierarchy.superClass(current)
      ) {
        if (!hierarchy.methodNames(current)?.has("canPickUpLoot")) continue;
        const source = sourceOf(current);
        return !(source && alwaysReturnsFalse(source, "canPickUpLoot"));
      }
      return false;
    }

    function hasTrueOverride(internal: string, methodName: string): boolean {
      for (
        let current: string | null = internal;
        current && current !== LIVING_ENTITY;
        current = hierarchy.superClass(current)
      ) {
        const source = sourceOf(current);
        if (source && returnsTrue(source, methodName)) return true;
      }
      return false;
    }

    function callsAbove(internal: string, methodName: string, literalTrue: boolean): boolean {
      for (let current: string | null = internal; current && current !== MOB; current = hierarchy.superClass(current)) {
        const source = sourceOf(current);
        if (!source) continue;
        if (literalTrue ? callsWithTrue(source, methodName) : callsMethod(source, methodName)) return true;
      }
      return false;
    }

    return impl;
  },
};

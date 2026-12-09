import type { FeatureModule } from "#core/pipeline/module";
import { controlsPlayer } from "#features/entities/parsers/behavior";
import type { EntityModuleImpl } from "#features/entities/types";
import type { EntityData } from "#types/entity";

import { createEntityModuleContext } from "./context.ts";

const LIVING_ENTITY = "net/minecraft/world/entity/LivingEntity";
const BUCKETABLE = "net/minecraft/world/entity/Bucketable";
const PLAYER_RIDEABLE = "net/minecraft/world/entity/PlayerRideable";
const ITEM_STEERABLE = "net/minecraft/world/entity/ItemSteerable";
const BOAT_WIDTH = 1.375;

export const entityTraitsModule: FeatureModule<EntityData> = {
  id: "entity.traits",
  group: "entity",
  properties: ["undead", "bucketable", "ridesInBoats", "rideable", "saddleable"],
  requires: ["entity.registry", "shared.entity-classes", "shared.entity-tags"],
  create(ctx) {
    const { hierarchy, tags, sourceOf, living, pushable } = createEntityModuleContext(ctx);

    const impl: EntityModuleImpl = {
      apply(row, _ctx, { candidate }) {
        const internal = candidate.internalClass;
        const isLiving = living(internal);
        const canPush = pushable(internal);

        row.undead = tags.undead.has(row.id);
        row.bucketable = internal !== null && hierarchy.implementsInterface(internal, BUCKETABLE);
        row.rideable =
          internal !== null &&
          (hierarchy.implementsInterface(internal, PLAYER_RIDEABLE) ||
            hierarchy.implementsInterface(internal, ITEM_STEERABLE) ||
            hasPlayerController(internal));
        row.saddleable = tags.saddleable.has(row.id);
        row.ridesInBoats = ridesInBoats(isLiving, tags.cannotBePushedOntoBoats.has(row.id), candidate.width, canPush);
      },
    };

    /** Happy Ghast is not PlayerRideable; it returns the harnessed player from getControllingPassenger. */
    function hasPlayerController(internal: string): boolean {
      for (
        let current: string | null = internal;
        current && current !== LIVING_ENTITY;
        current = hierarchy.superClass(current)
      ) {
        if (!hierarchy.methodNames(current)?.has("getControllingPassenger")) continue;
        const source = sourceOf(current);
        if (source && controlsPlayer(source)) return true;
      }
      return false;
    }

    return impl;
  },
};

export function ridesInBoats(living: boolean, excluded: boolean, width: number, pushable: boolean): boolean {
  return living && pushable && !excluded && width < BOAT_WIDTH;
}

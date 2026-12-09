import type { FeatureModule } from "#core/pipeline/module";
import { entityTypeIdsFromArgs } from "#features/items/parsers/special";
import type { ItemModuleImpl, ItemRegistryData } from "#features/items/types";
import type { ItemData } from "#types/item";

export const mobVisibilityModule: FeatureModule<ItemData> = {
  id: "item.mob-visibility",
  group: "item",
  properties: ["loweredMobVisibilityTargets"],
  requires: ["item.registry"],
  create(ctx) {
    const entityIds = ctx.data<ItemRegistryData>("item.registry").entityIds;
    const impl: ItemModuleImpl = {
      setters: {
        loweredMobVisibility(props, { args }) {
          const targets = entityTypeIdsFromArgs(args, entityIds);
          if (targets.length > 0) props.loweredMobVisibilityTargets = targets;
        },
      },
      apply(row, _ctx, { props }) {
        if (props.loweredMobVisibilityTargets) {
          row.loweredMobVisibilityTargets = props.loweredMobVisibilityTargets;
        }
      },
    };
    return impl;
  },
};

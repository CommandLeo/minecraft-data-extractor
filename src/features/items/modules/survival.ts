import type { FeatureModule } from "#core/pipeline/module";
import { isSurvivalObtainable } from "#features/items/survival-data";
import type { ItemModuleImpl } from "#features/items/types";
import type { ItemData } from "#types/item";

export const survivalModule: FeatureModule<ItemData> = {
  id: "item.survival",
  group: "item",
  properties: ["survivalObtainable"],
  create() {
    const impl: ItemModuleImpl = {
      apply(row, _ctx, { candidate }) {
        row.survivalObtainable = isSurvivalObtainable(`minecraft:${candidate.id}`);
      },
    };
    return impl;
  },
};

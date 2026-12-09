import { getNumberLiteral } from "#core/java";
import type { FeatureModule } from "#core/pipeline/module";
import { ITEM_TAG_DIRECTORIES, loadRawTags } from "#core/tags";
import { formatRepairable, itemRepairableIds, resolveRepairable } from "#features/items/parsers/common";
import type { ItemModuleImpl } from "#features/items/types";
import type { ItemData } from "#types/item";

export const villagerFoodModule: FeatureModule<ItemData> = {
  id: "item.villager-food",
  group: "item",
  properties: ["villagerFood", "villagerFoodNutrition"],
  create() {
    const impl: ItemModuleImpl = {
      setters: {
        villagerFood(props, { args }) {
          const value = getNumberLiteral(args[0]);
          if (value !== null) props.villagerFood = { nutrition: value };
        },
      },
      apply(row, _ctx, { props }) {
        row.villagerFood = props.villagerFood !== undefined;
        if (props.villagerFood) row.villagerFoodNutrition = props.villagerFood.nutrition;
      },
    };
    return impl;
  },
};

export const cooldownModule: FeatureModule<ItemData> = {
  id: "item.cooldown",
  group: "item",
  properties: ["useCooldown"],
  create() {
    const impl: ItemModuleImpl = {
      setters: {
        useCooldown(props, { args }) {
          const value = getNumberLiteral(args[0]);
          if (value !== null) props.useCooldown = value;
        },
      },
      apply(row, _ctx, { props }) {
        if (props.useCooldown !== undefined) row.useCooldown = props.useCooldown;
      },
    };
    return impl;
  },
};

export const repairableModule: FeatureModule<ItemData> = {
  id: "item.repairable",
  group: "item",
  properties: ["repairItems"],
  requires: ["item.registry", "shared.tag-ids"],
  create(ctx) {
    const rawTags = loadRawTags(ctx.zip, ITEM_TAG_DIRECTORIES);
    const ids = itemRepairableIds(ctx);
    const impl: ItemModuleImpl = {
      setters: {
        repairable(props, { args }) {
          const value = formatRepairable(args[0], ids);
          if (value) props.repairItems = value;
        },
      },
      apply(row, _ctx, { props }) {
        if (props.repairItems) row.repairItems = resolveRepairable(props.repairItems, rawTags);
      },
    };
    return impl;
  },
};

import { findFieldAccess } from "#core/java";
import type { FeatureModule } from "#core/pipeline/module";
import type { ContextIntData } from "#features/items/parsers/context-int";
import type { ItemModuleImpl } from "#features/items/types";
import type { ItemData } from "#types/item";

export const composterModule: FeatureModule<ItemData> = {
  id: "item.composter",
  group: "item",
  properties: ["compostable", "compostChance", "compostLevelIncrease"],
  requires: ["item.context-int"],
  create(ctx) {
    const data = ctx.data<ContextIntData>("item.context-int");
    const impl: ItemModuleImpl = {
      initProps(props) {
        props.compostable = false;
      },
      setters: {
        compostable(props, { args }) {
          const access = findFieldAccess(args[0], ["ContextIntProviders", "NumberProviders"]);
          if (!access) return;
          const chance = data.composterChances.get(access.field);
          if (chance === undefined) return;
          props.compostable = true;
          props.compostChance = chance;
          props.compostLevelIncrease = 1;
        },
      },
      apply(row, _ctx, { candidate, props }) {
        const legacyChance = data.legacyComposterChances.get(`minecraft:${candidate.id}`);
        if (legacyChance !== undefined) {
          row.compostable = true;
          row.compostChance = legacyChance;
          row.compostLevelIncrease = 1;
          return;
        }
        row.compostable = props.compostable ?? false;
        if (props.compostChance !== undefined) row.compostChance = props.compostChance;
        if (props.compostLevelIncrease !== undefined) {
          row.compostLevelIncrease = props.compostLevelIncrease;
        }
      },
    };
    return impl;
  },
};

export const cookingFuelModule: FeatureModule<ItemData> = {
  id: "item.cooking-fuel",
  group: "item",
  properties: ["cookingFuel", "cookingBurnTime"],
  requires: ["item.context-int"],
  create(ctx) {
    const data = ctx.data<ContextIntData>("item.context-int");
    const impl: ItemModuleImpl = {
      setters: {
        cookingFuel(props, { args }) {
          const access = findFieldAccess(args[0], ["ContextIntProviders", "NumberProviders"]);
          if (!access) return;
          const burnTime = data.cookingFuelBurnTimes.get(access.field);
          if (burnTime === undefined) return;
          props.cookingFuel = { burnTime };
        },
      },
      apply(row, _ctx, { candidate, props }) {
        const legacyBurnTime = data.legacyCookingFuelBurnTimes.get(`minecraft:${candidate.id}`);
        if (legacyBurnTime !== undefined) {
          row.cookingFuel = true;
          row.cookingBurnTime = legacyBurnTime;
          return;
        }
        row.cookingFuel = props.cookingFuel !== undefined;
        if (props.cookingFuel) row.cookingBurnTime = props.cookingFuel.burnTime;
      },
    };
    return impl;
  },
};

import { findFieldAccess, getMethodArguments, getNumberLiteral } from "#core/java";
import type { FeatureModule } from "#core/pipeline/module";
import { parseFoods } from "#features/items/parsers/foods";
import type { ItemModuleImpl } from "#features/items/types";
import type { ItemData } from "#types/item";

export const foodModule: FeatureModule<ItemData> = {
  id: "item.food",
  group: "item",
  properties: ["food", "foodNutrition", "foodSaturation", "foodAlwaysEdible"],
  classes: [{ key: "foods", names: ["net/minecraft/world/food/Foods"] }],
  create(ctx) {
    const foods = parseFoods(ctx.source("foods"));
    const impl: ItemModuleImpl = {
      setters: {
        food(props, { args, node }) {
          const access = findFieldAccess(args[0], "Foods");
          if (access?.field && access.object === "Foods") {
            const food = foods.get(access.field);
            if (food) {
              props.food = food;
              return;
            }
          }

          let nutrition = 0;
          let saturationModifier = 0;
          let alwaysEdible = false;
          for (const invocation of node.descendantsOfType("method_invocation")) {
            const name = invocation.childForFieldName("name")?.text;
            const invocationArgs = getMethodArguments(invocation);
            if (name === "nutrition") nutrition = getNumberLiteral(invocationArgs[0]) || 0;
            else if (name === "saturationModifier") saturationModifier = getNumberLiteral(invocationArgs[0]) || 0;
            else if (name === "alwaysEdible") alwaysEdible = true;
          }
          if (nutrition > 0) {
            props.food = {
              nutrition,
              saturation: Math.round(nutrition * saturationModifier * 2 * 100) / 100,
              ...(alwaysEdible ? { alwaysEdible: true } : {}),
            };
          }
        },
      },
      apply(row, _ctx, { props }) {
        row.food = props.food !== undefined;
        if (!props.food) return;
        row.foodNutrition = props.food.nutrition;
        row.foodSaturation = props.food.saturation;
        row.foodAlwaysEdible = props.food.alwaysEdible === true;
      },
    };
    return impl;
  },
};

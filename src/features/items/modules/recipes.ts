import type { FeatureModule } from "#core/pipeline/module";
import { extractRecipeData } from "#features/items/parsers/recipes";
import type { ItemModuleImpl, ItemRegistryData } from "#features/items/types";
import type { ItemData, RecipeData } from "#types/item";

export const recipesModule: FeatureModule<ItemData> = {
  id: "item.recipes",
  group: "item",
  properties: [
    "craftable",
    "brewingIngredient",
    "itemTags",
    "smeltable",
    "cookingTime",
    "cookingExperience",
    "smokerSmeltable",
    "blastFurnaceSmeltable",
  ],
  requires: ["item.registry"],
  classes: [
    {
      key: "potionBrewing",
      names: ["net/minecraft/world/item/alchemy/PotionBrewing"],
      optional: true,
    },
  ],
  create(ctx) {
    const data: RecipeData = extractRecipeData(ctx.zip, {
      potionBrewing: ctx.source("potionBrewing"),
      itemFields: ctx.data<ItemRegistryData>("item.registry").fields,
    });
    const impl: ItemModuleImpl = {
      data,
      apply(row, _ctx, { candidate }) {
        const fullId = `minecraft:${candidate.id}`;
        row.craftable = data.craftableItemIds.has(fullId);
        row.brewingIngredient = data.brewingIngredientIds.has(fullId);
        row.itemTags = data.itemTagsMap.get(fullId) ?? [];
        row.smeltable = false;
        const smeltable = data.smeltableMap.get(fullId);
        if (!smeltable) return;
        row.smeltable = true;
        row.cookingTime = smeltable.cookingTime;
        row.cookingExperience = smeltable.experience;
        row.smokerSmeltable = smeltable.smoker;
        row.blastFurnaceSmeltable = smeltable.blastFurnace;
      },
    };
    return impl;
  },
};

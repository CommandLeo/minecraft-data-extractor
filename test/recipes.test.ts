import { describe, expect, test } from "bun:test";

import AdmZip from "adm-zip";

import { extractRecipeData } from "#features/items/parsers/recipes";

function recipeZip(): AdmZip {
  const zip = new AdmZip();
  const add = (name: string, data: unknown) => zip.addFile(name, Buffer.from(JSON.stringify(data)));
  add("data/minecraft/tags/item/logs.json", { values: ["minecraft:oak_log"] });
  add("data/minecraft/recipe/sword.json", {
    type: "minecraft:crafting_shaped",
    result: { id: "minecraft:diamond_sword" },
  });
  add("data/minecraft/recipe/raw_iron.json", {
    type: "minecraft:smelting",
    cookingtime: 200,
    experience: 0.7,
    ingredient: "minecraft:raw_iron",
  });
  add("data/minecraft/recipe/oak_log.json", {
    type: "smelting",
    cookingtime: 300,
    experience: 0.1,
    ingredient: ["#minecraft:logs"],
  });
  add("data/minecraft/recipe/cod.json", { type: "minecraft:smoking", ingredient: "minecraft:cod" });
  add("data/minecraft/recipe/iron_ore.json", { type: "minecraft:blasting", ingredient: "minecraft:iron_ore" });
  add("data/minecraft/recipe/brew.json", { type: "minecraft:brewing", reagent: { item: "minecraft:nether_wart" } });
  add("data/minecraft/recipes/legacy_sand.json", { type: "smelting", ingredient: "minecraft:sand" });
  return zip;
}

describe("recipe data", () => {
  test("reads crafting, smelting, and brewing recipes from both data directories", () => {
    const data = extractRecipeData(recipeZip());

    expect(data.craftableItemIds.has("minecraft:diamond_sword")).toBe(true);
    expect(data.smeltableMap.get("minecraft:raw_iron")).toEqual({
      cookingTime: 200,
      experience: 0.7,
      smoker: false,
      blastFurnace: false,
    });
    expect(data.smeltableMap.get("minecraft:sand")?.cookingTime).toBe(200);
    expect(data.brewingIngredientIds.has("minecraft:nether_wart")).toBe(true);
  });

  test("resolves tag ingredients and marks smoking and blasting support", () => {
    const data = extractRecipeData(recipeZip());

    expect(data.itemTagsMap.get("minecraft:oak_log")).toContain("minecraft:logs");
    expect(data.smeltableMap.get("minecraft:oak_log")?.cookingTime).toBe(300);
    expect(data.smeltableMap.get("minecraft:cod")).toMatchObject({ smoker: true, blastFurnace: false });
    expect(data.smeltableMap.get("minecraft:iron_ore")).toMatchObject({ smoker: false, blastFurnace: true });
  });

  test("reads 26.2 brewing mixes from PotionBrewing when there is no brewing JSON", () => {
    const zip = new AdmZip();
    const source = `
class PotionBrewing {
  public static void addVanillaMixes(Builder builder) {
    builder.addContainer(Items.POTION);
    builder.addContainerRecipe(Items.POTION, Items.GUNPOWDER, Items.SPLASH_POTION);
    builder.addMix(Potions.AWKWARD, Items.NETHER_WART, Potions.WATER);
    builder.addStartMix(Items.BLAZE_POWDER, Potions.MUNDANE);
  }
}`;
    const itemFields = new Map([
      ["GUNPOWDER", "gunpowder"],
      ["NETHER_WART", "nether_wart"],
      ["BLAZE_POWDER", "blaze_powder"],
    ]);

    const data = extractRecipeData(zip, { potionBrewing: source, itemFields });

    expect([...data.brewingIngredientIds].toSorted()).toEqual([
      "minecraft:blaze_powder",
      "minecraft:gunpowder",
      "minecraft:nether_wart",
    ]);
  });

  test("prefers brewing JSON over the legacy code path", () => {
    const data = extractRecipeData(recipeZip(), {
      potionBrewing:
        "class PotionBrewing { void addVanillaMixes(Builder b) { b.addStartMix(Items.BLAZE_POWDER, null); } }",
      itemFields: new Map([["BLAZE_POWDER", "blaze_powder"]]),
    });

    expect(data.brewingIngredientIds.has("minecraft:nether_wart")).toBe(true);
    expect(data.brewingIngredientIds.has("minecraft:blaze_powder")).toBe(false);
  });
});

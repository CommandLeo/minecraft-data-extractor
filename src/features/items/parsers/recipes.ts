import { findFieldAccess, findMethodBody, getMethodArguments, parseJavaSource } from "#core/java";
import {
  ITEM_TAG_DIRECTORIES,
  invertTags,
  loadRawTags,
  normalizeId,
  resolveTag as resolveTagEntries,
} from "#core/tags";
import type { Jar } from "#core/zip";
import type { RecipeData, SmeltableInfo } from "#types/item";

function extractIngredients(
  ingredient: string | string[] | { item?: string; tag?: string } | { item?: string; tag?: string }[] | undefined,
  resolveTag: (tag: string) => string[],
): string[] {
  if (!ingredient) return [];
  const results: string[] = [];
  const add = (idOrTag: string) => {
    if (idOrTag.startsWith("#")) results.push(...resolveTag(idOrTag));
    else results.push(normalizeId(idOrTag));
  };

  if (typeof ingredient === "string") {
    add(ingredient);
  } else if (Array.isArray(ingredient)) {
    for (const item of ingredient) {
      if (typeof item === "string") add(item);
      else if (item?.item) add(item.item);
      else if (item?.tag) add(`#${item.tag.replace(/^#/, "")}`);
    }
  }
  return results;
}

interface RecipeSources {
  /** 26.2 keeps brewing mixes in code instead of recipe JSON. */
  potionBrewing?: string;
  itemFields?: ReadonlyMap<string, string>;
}

export function extractRecipeData(zip: Jar, sources: RecipeSources = {}): RecipeData {
  const rawTags = loadRawTags(zip, ITEM_TAG_DIRECTORIES);
  const itemTagsMap = invertTags(rawTags);

  const tagCache = new Map<string, string[]>();
  const resolveTag = (tagId: string): string[] => {
    const cached = tagCache.get(tagId);
    if (cached) return cached;
    const resolved = resolveTagEntries(rawTags, tagId);
    tagCache.set(tagId, resolved);
    return resolved;
  };

  const craftableItemIds = new Set<string>();
  const brewingIngredientIds = new Set<string>();
  let sawBrewingRecipe = false;
  const smeltingBase = new Map<string, { cookingTime: number; experience: number }>();
  const smokingItemIds = new Set<string>();
  const blastingItemIds = new Set<string>();
  const smeltableMap = new Map<string, SmeltableInfo>();

  const CRAFTING_TYPES = new Set([
    "crafting_shaped",
    "crafting_shapeless",
    "crafting_transmute",
    "crafting_trasmute",
    "stonecutting",
  ]);

  for (const entry of zip.getEntries()) {
    if (
      !entry.entryName.startsWith("data/minecraft/recipes/") &&
      !entry.entryName.startsWith("data/minecraft/recipe/")
    ) {
      continue;
    }
    if (!entry.entryName.endsWith(".json")) continue;

    try {
      const data = JSON.parse(entry.getData().toString("utf-8")) as {
        type?: string;
        result?: string | { id?: string };
        reagent?: string | { item?: string };
        cookingtime?: number;
        experience?: number;
        ingredient?: string | string[] | { item?: string; tag?: string } | { item?: string; tag?: string }[];
      };
      const type = (data.type ?? "").replace("minecraft:", "");

      if (CRAFTING_TYPES.has(type)) {
        const resultId = typeof data.result === "string" ? data.result : data.result?.id;
        if (resultId) craftableItemIds.add(normalizeId(resultId));
      }

      if (type === "brewing" && data.reagent) {
        sawBrewingRecipe = true;
        const reagentId = typeof data.reagent === "string" ? data.reagent : data.reagent.item;
        if (reagentId) brewingIngredientIds.add(normalizeId(reagentId));
      }

      if (type === "smelting" && data.ingredient) {
        for (const item of extractIngredients(data.ingredient, resolveTag)) {
          if (!smeltingBase.has(item)) {
            smeltingBase.set(item, {
              cookingTime: data.cookingtime ?? 200,
              experience: data.experience ?? 0,
            });
          }
        }
      }

      if (type === "smoking" && data.ingredient) {
        for (const item of extractIngredients(data.ingredient, resolveTag)) smokingItemIds.add(item);
      }

      if (type === "blasting" && data.ingredient) {
        for (const item of extractIngredients(data.ingredient, resolveTag)) blastingItemIds.add(item);
      }
    } catch {
      // Skip invalid JSON
    }
  }

  for (const [item, base] of smeltingBase) {
    smeltableMap.set(item, {
      cookingTime: base.cookingTime,
      experience: base.experience,
      smoker: smokingItemIds.has(item),
      blastFurnace: blastingItemIds.has(item),
    });
  }
  for (const item of smokingItemIds) {
    if (!smeltableMap.has(item)) {
      smeltableMap.set(item, {
        cookingTime: 100,
        experience: 0,
        smoker: true,
        blastFurnace: blastingItemIds.has(item),
      });
    }
  }
  for (const item of blastingItemIds) {
    if (!smeltableMap.has(item)) {
      smeltableMap.set(item, { cookingTime: 100, experience: 0, smoker: smokingItemIds.has(item), blastFurnace: true });
    }
  }

  if (!sawBrewingRecipe) {
    for (const id of parseLegacyBrewingIngredients(sources.potionBrewing, sources.itemFields)) {
      brewingIngredientIds.add(id);
    }
  }

  return { craftableItemIds, brewingIngredientIds, smeltableMap, itemTagsMap };
}

/** 26.2 registers brewing reagents in PotionBrewing.addVanillaMixes instead of recipe JSON. */
function parseLegacyBrewingIngredients(
  source: string | undefined,
  itemFields: ReadonlyMap<string, string> | undefined,
): Set<string> {
  const ids = new Set<string>();
  if (!source || !itemFields) return ids;
  const body = findMethodBody(parseJavaSource(source), "addVanillaMixes");
  if (!body) return ids;
  // The item is the second argument for addMix/addContainerRecipe, first for addStartMix.
  const itemArg: Record<string, number> = { addMix: 1, addStartMix: 0, addContainerRecipe: 1 };
  for (const call of body.descendantsOfType("method_invocation")) {
    const name = call.childForFieldName("name")?.text;
    const index = name ? itemArg[name] : undefined;
    if (index === undefined) continue;
    const access = findFieldAccess(getMethodArguments(call)[index], "Items");
    const id = access ? itemFields.get(access.field) : undefined;
    if (id) ids.add(`minecraft:${id}`);
  }
  return ids;
}

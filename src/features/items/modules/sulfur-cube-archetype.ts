import type { FeatureModule } from "#core/pipeline/module";
import { parseSulfurCubeArchetypeMappings, pickSulfurCubeArchetype } from "#features/items/parsers/special";
import type { ItemModuleImpl } from "#features/items/types";
import type { ItemData, RecipeData } from "#types/item";

export const sulfurCubeArchetypeModule: FeatureModule<ItemData> = {
  id: "item.sulfur-cube-archetype",
  group: "item",
  properties: ["sulfurCubeArchetype"],
  requires: ["item.recipes"],
  classes: [
    { key: "itemTags", names: ["net/minecraft/tags/ItemTags"] },
    { key: "sulfurCubeArchetypes", names: ["net/minecraft/world/entity/SulfurCubeArchetypes"] },
  ],
  create(ctx) {
    const mappings = parseSulfurCubeArchetypeMappings(ctx.source("itemTags"), ctx.source("sulfurCubeArchetypes"));
    const recipes = ctx.data<RecipeData>("item.recipes");
    const archetypes = new Map<string, string>();
    for (const [itemId, tags] of recipes.itemTagsMap) {
      const archetype = pickSulfurCubeArchetype(tags, mappings);
      if (archetype) archetypes.set(itemId, archetype);
    }

    const impl: ItemModuleImpl = {
      apply(row, _ctx, { candidate }) {
        const archetype = archetypes.get(`minecraft:${candidate.id}`);
        if (archetype) row.sulfurCubeArchetype = archetype;
      },
    };
    return impl;
  },
};

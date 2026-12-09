import { getVariableDeclarator, parseJavaSource, typeBaseName } from "#core/java";
import { formatCount, printDetail, printWarning } from "#core/log";
import type { ModuleContext, ModuleImpl } from "#core/pipeline/module";
import { colorVariants, weatheringVariants } from "#core/variants";
import type { DyeColorData } from "#features/shared/dye-colors";
import type { WeatheringPrefixData } from "#features/shared/weathering-prefixes";
import type { ItemData } from "#types/item";

import { buildItemSetterMap, evaluateItemProperties } from "./evaluate.ts";
import { armorModule } from "./modules/armor.ts";
import { blastResistantModule } from "./modules/blast-resistant.ts";
import { brewingFuelModule } from "./modules/brewing-fuel.ts";
import { composterModule, cookingFuelModule } from "./modules/consumables.ts";
import { contextIntModule } from "./modules/context-int.ts";
import { creativeTabsModule } from "./modules/creative-tabs.ts";
import { equippableModule } from "./modules/equippable.ts";
import { enchantableModule, fireImmuneModule } from "./modules/flags.ts";
import { foodModule } from "./modules/food.ts";
import { gameDefaultsModule } from "./modules/game-defaults.ts";
import { jukeboxModule } from "./modules/jukebox.ts";
import { villagerFoodModule, cooldownModule, repairableModule } from "./modules/misc.ts";
import { mobVisibilityModule } from "./modules/mob-visibility.ts";
import { rarityModule } from "./modules/rarity.ts";
import { recipesModule } from "./modules/recipes.ts";
import { itemRegistryModule } from "./modules/registry.ts";
import { stackModule } from "./modules/stack.ts";
import { sulfurCubeArchetypeModule } from "./modules/sulfur-cube-archetype.ts";
import { survivalModule } from "./modules/survival.ts";
import { waypointModule } from "./modules/waypoint.ts";
import { weaponModule } from "./modules/weapon.ts";
import { resolveItemDisplayName } from "./parsers/item-id.ts";
import type { ItemCandidate, ItemModuleImpl, ItemProperties, ItemRegistryData } from "./types.ts";

export const itemModules: import("#core/pipeline/module").FeatureModule<ItemData>[] = [
  itemRegistryModule,
  gameDefaultsModule,
  contextIntModule,
  stackModule,
  rarityModule,
  enchantableModule,
  fireImmuneModule,
  blastResistantModule,
  brewingFuelModule,
  jukeboxModule,
  villagerFoodModule,
  cooldownModule,
  repairableModule,
  equippableModule,
  waypointModule,
  mobVisibilityModule,
  foodModule,
  composterModule,
  cookingFuelModule,
  weaponModule,
  armorModule,
  recipesModule,
  sulfurCubeArchetypeModule,
  creativeTabsModule,
  survivalModule,
];

export function extractItemRows(
  ctx: ModuleContext,
  impls: Map<string, ModuleImpl<ItemData, import("./types.ts").ItemEvalState>>,
): ItemData[] {
  const source = ctx.source("items");
  if (!source) throw new Error("Items.java was not decompiled");
  const implList = [...impls.values()] as ItemModuleImpl[];
  const setters = buildItemSetterMap(implList);
  const dyeColors = ctx.data<DyeColorData>("shared.dye-colors").colors;
  const weathering = ctx.data<WeatheringPrefixData>("shared.weathering-prefixes");
  const registry = ctx.data<ItemRegistryData>("item.registry");

  const tree = parseJavaSource(source);
  const body = tree.rootNode.descendantsOfType("class_declaration")[0]?.childForFieldName("body");
  if (!body) throw new Error("No class body found in Items.java");

  const items = new Map<string, ItemData>();

  const fields = body.namedChildren.filter(c => c.type === "field_declaration");
  printDetail(`extracting properties of ${formatCount(fields.length)} items`, 2);
  const progress = ctx.progress(fields.length, "items");
  let processed = 0;

  try {
    for (const field of fields) {
      const declarator = getVariableDeclarator(field);
      const fieldName = declarator?.name ?? "";
      progress.update(processed, fieldName.toLowerCase());
      try {
        const type = field.childForFieldName("type");
        const typeText = type?.text ?? "";
        const typeName = type ? typeBaseName(type) : "";
        const value = declarator?.value ?? null;
        if (!fieldName) continue;
        const fieldNameLower = fieldName.toLowerCase();
        const id = registry.fields.get(fieldName);
        if (!id) throw new Error(`Items.${fieldName} has no item id`);

        const baseCandidate: ItemCandidate = {
          id,
          fieldName,
          fieldNameLower,
          typeText,
          variant: null,
        };
        if (typeName === "Item") {
          emit(
            baseCandidate,
            evaluateItemProperties(value, baseCandidate, implList, setters, ctx, body),
            implList,
            ctx,
            items,
          );
        } else if (typeName === "ColorCollection") {
          const props = evaluateItemProperties(value, baseCandidate, implList, setters, ctx, body);
          for (const variant of colorVariants(id, dyeColors)) {
            emit(
              { ...baseCandidate, id: variant.id, variant: { kind: "color", color: variant.color } },
              props,
              implList,
              ctx,
              items,
            );
          }
        } else if (typeName === "WeatheringCopperCollection") {
          const props = evaluateItemProperties(value, baseCandidate, implList, setters, ctx, body);
          for (const variant of weatheringVariants(id, weathering.variants, weathering.specialNames)) {
            emit(
              { ...baseCandidate, id: variant.id, variant: { kind: "weather", prefix: variant.prefix } },
              props,
              implList,
              ctx,
              items,
            );
          }
        } else {
          printWarning(`item extractor skipped unsupported field type '${typeName}' for Items.${fieldName}`);
        }
      } finally {
        progress.update(++processed, fieldName.toLowerCase());
      }
    }
    progress.done();
  } finally {
    progress.close();
  }

  return Array.from(items.values()).toSorted((a, b) => a.id.localeCompare(b.id));
}

function emit(
  candidate: ItemCandidate,
  props: ItemProperties,
  impls: ItemModuleImpl[],
  ctx: ModuleContext,
  items: Map<string, ItemData>,
): void {
  const row: ItemData = { id: `minecraft:${candidate.id}`, name: resolveItemDisplayName(candidate.id, ctx.lang) };
  const state = { candidate, props, extra: {} };
  for (const impl of impls) impl.apply?.(row, ctx, state);
  items.set(candidate.id, row);
}

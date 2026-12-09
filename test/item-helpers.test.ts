import { describe, expect, test } from "bun:test";

import { getVariableDeclarator, parseJavaSource } from "#core/java";
import type { ModuleContext } from "#core/pipeline/module";
import { buildItemSetterMap, evaluateItemProperties } from "#features/items/evaluate";
import { cookingFuelModule } from "#features/items/modules/consumables";
import type { GameDefaultsData } from "#features/items/modules/game-defaults";
import { stackModule } from "#features/items/modules/stack";
import type { ContextIntData } from "#features/items/parsers/context-int";
import type { ItemCandidate, ItemModuleImpl } from "#features/items/types";

const SOURCE = `
class Items {
  public static final Item OAK_BOAT = registerBoat(ItemIds.OAK_BOAT);
  private static Item registerBoat(final ResourceKey<Item> id) {
    return registerItem(id, new Item.Properties().cookingFuel(ContextIntProviders.COOKING_TIME_BOATS));
  }
  private static Item registerItem(final ResourceKey<Item> id, final Item.Properties properties) {
    return finishItem(id, properties.stacksTo(1));
  }
  private static Item finishItem(final ResourceKey<Item> id, final Item.Properties properties) {
    return null;
  }
}
`;

const DEFAULTS: GameDefaultsData = {
  defaultMaxStackSize: 64,
  propertiesMethodStackSizes: new Map(),
  baseAttackDamage: 1,
  baseAttackSpeed: 4,
};

const CONTEXT_INT: ContextIntData = {
  composterChances: new Map(),
  cookingFuelBurnTimes: new Map([["COOKING_TIME_BOATS", 1200]]),
  legacyComposterChances: new Map(),
  legacyCookingFuelBurnTimes: new Map(),
};

const DATA = new Map<string, unknown>([
  ["item.game-defaults", DEFAULTS],
  ["item.context-int", CONTEXT_INT],
]);

const ctx = { data: (key: string) => DATA.get(key) } as unknown as ModuleContext;
const impls = [stackModule.create(ctx), cookingFuelModule.create(ctx)] as ItemModuleImpl[];
const setters = buildItemSetterMap(impls);
const candidate: ItemCandidate = {
  id: "oak_boat",
  fieldName: "OAK_BOAT",
  fieldNameLower: "oak_boat",
  typeText: "Item",
  variant: null,
};

function evaluate(followHelpers: boolean) {
  const tree = parseJavaSource(SOURCE);
  const classBody = tree.rootNode.descendantsOfType("class_declaration")[0]?.childForFieldName("body") ?? undefined;
  const field = tree.rootNode.descendantsOfType("field_declaration")[0];
  const value = (field ? getVariableDeclarator(field)?.value : null) ?? null;
  return evaluateItemProperties(value, candidate, impls, setters, ctx, followHelpers ? classBody : undefined);
}

describe("item helper methods", () => {
  test("reads builders from same-class helper bodies", () => {
    const props = evaluate(true);
    expect(props.stackSize).toBe(1);
    expect(props.cookingFuel).toEqual({ burnTime: 1200 });
  });

  test("ignores helper bodies when no class body is given", () => {
    const props = evaluate(false);
    expect(props.stackSize).toBe(64);
    expect(props.cookingFuel).toBeUndefined();
  });
});

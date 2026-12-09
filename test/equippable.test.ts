import { describe, expect, test } from "bun:test";

import { getVariableDeclarator, parseJavaSource } from "#core/java";
import type { ModuleContext } from "#core/pipeline/module";
import { buildItemSetterMap, evaluateItemProperties } from "#features/items/evaluate";
import { equippableModule } from "#features/items/modules/equippable";
import type { ItemCandidate, ItemModuleImpl } from "#features/items/types";

const impl = equippableModule.create({} as ModuleContext) as ItemModuleImpl;
const impls = [impl];
const setters = buildItemSetterMap(impls);
const candidate: ItemCandidate = {
  id: "test",
  fieldName: "TEST",
  fieldNameLower: "test",
  typeText: "Item",
  variant: null,
};

function slotFor(expression: string): string | undefined {
  const tree = parseJavaSource(`class Items { Item TEST = ${expression}; }`);
  const field = tree.rootNode.descendantsOfType("field_declaration")[0];
  const value = (field ? getVariableDeclarator(field)?.value : null) ?? null;
  return evaluateItemProperties(value, candidate, impls, setters, {} as ModuleContext).equippable?.slot;
}

describe("equippable", () => {
  test("reads delayed component factories", () => {
    expect(slotFor("new Item.Properties().delayedComponent(DataComponents.EQUIPPABLE, Equippable::saddle)")).toBe(
      "saddle",
    );
    expect(
      slotFor(
        "new Item.Properties().delayedComponent(DataComponents.EQUIPPABLE, context -> Equippable.harness(context, color))",
      ),
    ).toBe("body");
  });

  test("reads direct component builders", () => {
    expect(
      slotFor(
        "new Item.Properties().component(DataComponents.EQUIPPABLE, Equippable.builder(EquipmentSlot.HEAD).build())",
      ),
    ).toBe("head");
    expect(slotFor("new Item.Properties().component(DataComponents.EQUIPPABLE, Equippable.llamaSwag(color))")).toBe(
      "body",
    );
  });
});

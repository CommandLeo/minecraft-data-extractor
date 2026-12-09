import { describe, expect, test } from "bun:test";

import { buildItemsFieldMap, parseCreativeTabs } from "#features/items/parsers/creative-tabs";

const ITEMS = `
class Items {
  public static final Item DIAMOND = registerItem(ItemIds.DIAMOND);
  public static final Item RED_DYE = registerItem(ItemIds.RED_DYE);
  public static final ColorCollection<Item> WOOL = ColorCollection.registerBlockItems(BlockItemIds.WOOL);
  public static final ColorCollection<Item> WOOL_STAIRS = ColorCollection.registerBlockItems(BlockItemIds.WOOL_STAIRS);
  public static final Item HIDDEN = registerItem(ItemIds.HIDDEN);
}`;

const TABS = `
class CreativeModeTabs {
  public static void bootstrap() {
    Registry.register(registry, TEST_TAB, CreativeModeTab.builder(Row.TOP, 1)
      .title(Component.translatable("itemGroup.test"))
      .displayItems((parameters, output) -> {
        output.accept(Items.DIAMOND);
        output.accept(Items.RED_DYE.unaffected());
        registerColoredItems(output, order, Items.WOOL_STAIRS);
        generateSuspiciousStews(output);
      })
      .build());
    Registry.register(registry, SEARCH, CreativeModeTab.builder(Row.TOP, 2)
      .title(Component.translatable("itemGroup.search"))
      .displayItems((parameters, output) -> output.accept(Items.HIDDEN))
      .build());
  }
}`;

function fields() {
  return buildItemsFieldMap(
    ITEMS,
    new Map([
      ["DIAMOND", "diamond"],
      ["RED_DYE", "red_dye"],
      ["WOOL", "wool"],
      ["WOOL_STAIRS", "wool_stairs"],
      ["HIDDEN", "hidden"],
    ]),
  );
}

describe("creative tabs", () => {
  test("maps direct, colored, and generated entries to the tab title", () => {
    const tabs = parseCreativeTabs(
      TABS,
      fields(),
      { "itemGroup.test": "Test Tab", "itemGroup.search": "Search" },
      ["white", "red"],
      { variants: [], specialNames: new Map() },
    );

    expect(tabs.get("minecraft:diamond")).toEqual(["Test Tab"]);
    expect(tabs.get("minecraft:red_dye")).toEqual(["Test Tab"]);
    expect(tabs.get("minecraft:white_wool_stairs")).toEqual(["Test Tab"]);
    expect(tabs.get("minecraft:red_wool_stairs")).toEqual(["Test Tab"]);
    expect(tabs.get("minecraft:suspicious_stew")).toEqual(["Test Tab"]);
  });

  test("skips search tabs", () => {
    const tabs = parseCreativeTabs(TABS, fields(), { "itemGroup.search": "Search" }, [], {
      variants: [],
      specialNames: new Map(),
    });

    expect(tabs.has("minecraft:hidden")).toBe(false);
  });
});

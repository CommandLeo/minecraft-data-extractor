import { describe, expect, test } from "bun:test";

import AdmZip from "adm-zip";

import { parseContextIntData } from "#features/items/parsers/context-int";

const COMPOSTER_SOURCE = `
class ComposterBlock {
  static void bootStrap() {
    add(0.3F, Items.OAK_LOG);
    add(0.3F, Items.DRY_SHORT_GRASS);
  }

  private static void add(float value, ItemLike item) {
  }
}
`;

const FUEL_SOURCE = `
class FuelValues {
  static FuelValues vanillaBurnTimes(Provider registries, FeatureFlagSet enabledFeatures) {
    return vanillaBurnTimes(registries, enabledFeatures, 200);
  }

  static FuelValues vanillaBurnTimes(Provider registries, FeatureFlagSet enabledFeatures, int baseUnit) {
    return new Builder(registries, enabledFeatures)
      .add(Items.LAVA_BUCKET, baseUnit * 100)
      .add(ItemTags.LOGS, baseUnit * 3 / 2)
      .remove(ItemTags.NON_FLAMMABLE_WOOD)
      .add(Blocks.CHEST, baseUnit * 3 / 2)
      .add(ItemTags.WOOL, baseUnit / 2)
      .build();
  }
}
`;

const MODERN_SOURCE = `
class ContextIntProviders {
  static void bootstrap(BootstrapContext<ContextIntProvider> context) {
    context.register(COMPOSTABLE_LOW, compostable(blocks, 30));
    context.register(COMPOSTABLE_LOW_MEDIUM, compostable(50));
    context.register(COOKING_TIME_WOOD_BLOCKS, cooking(predicates, normal, fast, 300));
  }
}
`;

function tagZip(): AdmZip {
  const zip = new AdmZip();
  zip.addFile(
    "data/minecraft/tags/item/logs.json",
    Buffer.from(JSON.stringify({ values: ["minecraft:oak_log", "minecraft:crimson_stem"] })),
  );
  zip.addFile(
    "data/minecraft/tags/item/non_flammable_wood.json",
    Buffer.from(JSON.stringify({ values: ["minecraft:crimson_stem"] })),
  );
  zip.addFile("data/minecraft/tags/item/wool.json", Buffer.from(JSON.stringify({ values: ["minecraft:white_wool"] })));
  return zip;
}

describe("context-int parser", () => {
  test("reads the modern provider source", () => {
    const data = parseContextIntData({
      contextIntProviders: MODERN_SOURCE,
      itemFields: new Map(),
      blockFields: new Map(),
      itemTags: new Map(),
      zip: tagZip(),
    });

    expect(data.composterChances.get("COMPOSTABLE_LOW")).toBe(0.3);
    expect(data.composterChances.get("COMPOSTABLE_LOW_MEDIUM")).toBe(0.5);
    expect(data.cookingFuelBurnTimes.get("COOKING_TIME_WOOD_BLOCKS")).toBe(300);
    expect(data.legacyComposterChances.size).toBe(0);
    expect(data.legacyCookingFuelBurnTimes.size).toBe(0);
  });

  test("reads legacy composter and fuel values", () => {
    const data = parseContextIntData({
      composterBlock: COMPOSTER_SOURCE,
      fuelValues: FUEL_SOURCE,
      itemFields: new Map([
        ["OAK_LOG", "oak_log"],
        ["DRY_SHORT_GRASS", "short_dry_grass"],
        ["LAVA_BUCKET", "lava_bucket"],
      ]),
      blockFields: new Map([["CHEST", "chest"]]),
      itemTags: new Map([
        ["LOGS", "logs"],
        ["NON_FLAMMABLE_WOOD", "non_flammable_wood"],
        ["WOOL", "wool"],
      ]),
      zip: tagZip(),
    });

    expect(data.legacyComposterChances.get("minecraft:oak_log")).toBe(0.3);
    expect(data.legacyComposterChances.get("minecraft:short_dry_grass")).toBe(0.3);

    expect(data.legacyCookingFuelBurnTimes.get("minecraft:lava_bucket")).toBe(20000);
    expect(data.legacyCookingFuelBurnTimes.get("minecraft:oak_log")).toBe(300);
    expect(data.legacyCookingFuelBurnTimes.get("minecraft:chest")).toBe(300);
    expect(data.legacyCookingFuelBurnTimes.get("minecraft:white_wool")).toBe(100);
    expect(data.legacyCookingFuelBurnTimes.has("minecraft:crimson_stem")).toBe(false);
  });
});

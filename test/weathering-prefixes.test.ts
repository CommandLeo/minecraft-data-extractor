import { describe, expect, test } from "bun:test";

import { parseWeatheringPrefixes } from "#features/shared/weathering-prefixes";

const COLLECTION = `
class WeatheringCopperCollection {
  public static final ByState<WeatherState> STATES = new ByState<>(
    WeatherState.UNAFFECTED, WeatherState.EXPOSED, WeatherState.WEATHERED, WeatherState.OXIDIZED
  );
  public static final WeatheringCopperCollection<String> PREFIXES = new WeatheringCopperCollection<>(
    new ByState<>("", "exposed_", "weathered_", "oxidized_"),
    new ByState<>("waxed_", "waxed_exposed_", "waxed_weathered_", "waxed_oxidized_")
  );
}
`;

const BLOCK_ITEM_IDS = `
class BlockItemIds {
  private static final ByState<String> COPPER_BLOCK_SPECIAL_NAMES =
    new ByState<>("copper_block", "copper", "copper", "copper");
}
`;

describe("weathering prefixes", () => {
  test("zips prefixes with states from the collection", () => {
    const { variants } = parseWeatheringPrefixes(COLLECTION, undefined);
    expect(variants).toHaveLength(8);
    expect(variants[0]).toEqual({ prefix: "", state: "UNAFFECTED" });
    expect(variants[1]).toEqual({ prefix: "exposed_", state: "EXPOSED" });
    expect(variants[4]).toEqual({ prefix: "waxed_", state: "UNAFFECTED" });
    expect(variants[7]).toEqual({ prefix: "waxed_oxidized_", state: "OXIDIZED" });
  });

  test("reads per-state special names from BlockItemIds", () => {
    const { specialNames } = parseWeatheringPrefixes(COLLECTION, BLOCK_ITEM_IDS);
    expect(specialNames.get("copper_block")).toEqual(
      new Map([
        ["UNAFFECTED", "copper_block"],
        ["EXPOSED", "copper"],
        ["WEATHERED", "copper"],
        ["OXIDIZED", "copper"],
      ]),
    );
  });
});

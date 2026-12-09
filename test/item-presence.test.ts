import { describe, expect, test } from "bun:test";

import { parseBlockItemIds } from "#features/shared/id-constants";

const SOURCE = `
class BlockItemIds {
  public static final BlockItemId OAK_PLANKS = BlockItemId.create("oak_planks");
  public static final BlockItemId BRITTLE_ICE = BlockItemId.create("brittle_ice");
  public static final ColorCollection<BlockItemId> WOOL = createSimpleColored("wool");
  public static final WeatheringCopperCollection<BlockItemId> COPPER_BARS = createSimpleCopper("copper_bars");
}
`;

const variants = {
  colors: ["white", "black"],
  weathering: {
    variants: [
      { prefix: "", state: "UNAFFECTED" },
      { prefix: "exposed_", state: "EXPOSED" },
    ],
    specialNames: new Map<string, Map<string, string>>(),
  },
};

describe("block item ids", () => {
  const ids = parseBlockItemIds(SOURCE, variants);

  test("keeps direct ids", () => {
    expect(ids.expandedBlocks.has("oak_planks")).toBe(true);
    expect(ids.expandedBlocks.has("brittle_ice")).toBe(true);
  });

  test("expands color collections", () => {
    expect(ids.expandedBlocks.has("white_wool")).toBe(true);
    expect(ids.expandedBlocks.has("black_wool")).toBe(true);
  });

  test("expands weathering collections", () => {
    expect(ids.expandedBlocks.has("copper_bars")).toBe(true);
    expect(ids.expandedBlocks.has("exposed_copper_bars")).toBe(true);
  });
});

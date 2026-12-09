import { describe, expect, test } from "bun:test";

import { parseJavaSource } from "#core/java";
import { resolveColorVariantMapColor, withWaterloggedMapColor } from "#features/blocks/modules/map-color";
import { parseDyeMapColors, parseMapColorPalette } from "#features/shared/map-colors";

const MAP_COLOR_SOURCE = `
package net.minecraft.world.level.material;

public class MapColor {
   public static final MapColor NONE = new MapColor(0, 0);
   public static final MapColor SNOW = new MapColor(8, 16777215);
   public static final MapColor STONE = new MapColor(11, 7368816);
   public static final MapColor COLOR_LIGHT_GREEN = new MapColor(19, 8375321);
}
`;

describe("map color palette", () => {
  const palette = parseMapColorPalette(MAP_COLOR_SOURCE);

  test("parses MapColor hex values", () => {
    expect(palette.stone).toBe("#707070");
    expect(palette.snow).toBe("#ffffff");
    expect(palette.color_light_green).toBe("#7fcc19");
  });

  test("maps none and color 0 to transparent", () => {
    expect(palette.none).toBe("transparent");
  });
});

const LEGACY_DYE_COLOR_SOURCE = `
public enum DyeColor {
   WHITE(0, "white", 16383998, MapColor.SNOW, MapColor.TERRACOTTA_WHITE, 15790320, 16777215),
   RED(14, "red", 11546150, MapColor.COLOR_RED, MapColor.TERRACOTTA_RED, 11743532, 16711680);
}
`;

const MODERN_DYE_COLOR_SOURCE = `
public enum DyeColor {
   WHITE(0, "white"),
   RED(14, "red");
}
`;

const MODERN_MAP_COLOR_SOURCE = `
public class MapColor {
   public static final MapColor SNOW = new MapColor(8, 16777215);
   public static final MapColor COLOR_RED = new MapColor(28, 10040115);
   public static final MapColor TERRACOTTA_WHITE = new MapColor(36, 13742497);
   public static final MapColor TERRACOTTA_RED = new MapColor(50, 9321518);
   public static final ColorCollection<MapColor> DYE_TO_DEFAULT_COLOR = new ColorCollection<>(SNOW, COLOR_RED);
   public static final ColorCollection<MapColor> DYE_TO_TERRACOTTA_COLOR = new ColorCollection<>(TERRACOTTA_WHITE, TERRACOTTA_RED);
}
`;

const DYE_MAP_COLORS = {
  default: { white: "snow", red: "color_red" },
  terracotta: { white: "terracotta_white", red: "terracotta_red" },
};

describe("dye map colors", () => {
  test("reads MapColor references from DyeColor constants", () => {
    expect(parseDyeMapColors(undefined, LEGACY_DYE_COLOR_SOURCE)).toEqual(DYE_MAP_COLORS);
  });

  test("reads the MapColor collections used by later versions", () => {
    expect(parseDyeMapColors(MODERN_MAP_COLOR_SOURCE, MODERN_DYE_COLOR_SOURCE)).toEqual(DYE_MAP_COLORS);
  });
});

describe("color variant map colors", () => {
  const field = parseJavaSource(`class Blocks {
    static final ColorCollection<Block> DYED_CANDLE_CAKE = register(
      BlockIds.DYED_CANDLE_CAKE,
      Blocks::register,
      (s, p) -> new CandleCakeBlock(DYED_CANDLE.pick(s), p),
      var0 -> Properties.ofLegacyCopy(CANDLE_CAKE)
    );
  }`).rootNode.descendantsOfType("field_declaration")[0]!;

  const overrideField = parseJavaSource(`class Blocks {
    static final ColorCollection<Block> DYED_CANDLE = register(
      color -> candleProperties(color == DyeColor.WHITE ? MapColor.WOOL : MapColor.DYE_TO_DEFAULT_COLOR.pick(color))
    );
  }`).rootNode.descendantsOfType("field_declaration")[0]!;

  test("keeps inherited map colors that do not depend on the dye", () => {
    expect(resolveColorVariantMapColor("none", "white", field)).toBe("none");
    expect(resolveColorVariantMapColor("stone", "white", field)).toBe("stone");
  });

  test("substitutes explicit color placeholders", () => {
    expect(resolveColorVariantMapColor("color", "white", field, undefined, DYE_MAP_COLORS)).toBe("snow");
    expect(
      resolveColorVariantMapColor(
        { "part=foot": "color", "part=head": "wool" },
        "white",
        field,
        undefined,
        DYE_MAP_COLORS,
      ),
    ).toEqual({
      "part=foot": "snow",
      "part=head": "wool",
    });
    expect(resolveColorVariantMapColor("terracotta", "red", field, undefined, DYE_MAP_COLORS)).toBe("terracotta_red");
  });

  test("applies per-color overrides from the properties", () => {
    expect(resolveColorVariantMapColor("color", "white", overrideField, undefined, DYE_MAP_COLORS)).toBe("wool");
    expect(resolveColorVariantMapColor("color", "red", overrideField, undefined, DYE_MAP_COLORS)).toBe("color_red");
  });
});

describe("waterlogged map colors", () => {
  test("waterlogs slabs except when the top face is full", () => {
    expect(withWaterloggedMapColor("wood", { "type=top": true, "type=bottom": false, "type=double": true })).toEqual({
      "waterlogged=true": { "type=top": "wood", "type=bottom": "water", "type=double": "wood" },
      "waterlogged=false": "wood",
    });
  });

  test("handles stairs and trapdoors", () => {
    expect(withWaterloggedMapColor("wood", { "half=top": true, "half=bottom": false })).toEqual({
      "waterlogged=true": { "half=top": "wood", "half=bottom": "water" },
      "waterlogged=false": "wood",
    });
    expect(
      withWaterloggedMapColor("wood", {
        "open=false": { "half=top": true, "half=bottom": false },
        "open=true": false,
      }),
    ).toEqual({
      "waterlogged=true": {
        "open=false": { "half=top": "wood", "half=bottom": "water" },
        "open=true": "water",
      },
      "waterlogged=false": "wood",
    });
  });

  test("uses water for non-full waterloggable blocks", () => {
    expect(withWaterloggedMapColor("none", false)).toEqual({
      "waterlogged=true": "water",
      "waterlogged=false": "none",
    });
  });

  test("keeps the block color when the top face is always full", () => {
    expect(withWaterloggedMapColor("wood", true)).toBe("wood");
    expect(withWaterloggedMapColor("wood", { "half=top": true, "half=bottom": true })).toBe("wood");
  });

  test("does not double-wrap an explicit waterlogged map color", () => {
    const explicit = { "waterlogged=true": "water", "waterlogged=false": "none" };
    expect(withWaterloggedMapColor(explicit, false)).toBe(explicit);
  });
});

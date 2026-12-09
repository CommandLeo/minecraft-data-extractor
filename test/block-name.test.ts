import { describe, expect, test } from "bun:test";

import { resolveBlockDisplayName } from "#features/blocks/registry";

const lang = {
  "language.code": "en_us",
  "block.minecraft.black_banner": "Black Banner",
  "block.minecraft.oak_planks": "Oak Planks",
  "block.minecraft.redstone_wire": "Redstone Wire",
};

const german = {
  "language.code": "deu_DE",
  "block.minecraft.black_banner": "Schwarzes Banner",
};

describe("block display names", () => {
  test("uses the block translation key", () => {
    expect(resolveBlockDisplayName("redstone_wire", lang)).toBe("Redstone Wire");
    expect(resolveBlockDisplayName("oak_planks", lang)).toBe("Oak Planks");
  });

  test("wall banners add the wall qualifier to the standing banner name", () => {
    expect(resolveBlockDisplayName("black_wall_banner", lang)).toBe("Black Wall Banner");
  });

  test("wall banners keep the translated name in other languages", () => {
    expect(resolveBlockDisplayName("black_wall_banner", german)).toBe("Schwarzes Banner");
  });

  test("fails instead of guessing a missing name", () => {
    expect(() => resolveBlockDisplayName("missing", lang)).toThrow("has no display name");
  });
});

import { describe, expect, test } from "bun:test";

import { getExtractionCache } from "#core/cache";

import { extractNames, parseLanguageNames } from "../src/extract-names.ts";

describe("language names", () => {
  test("derives ids from translation keys by domain", () => {
    expect(
      parseLanguageNames({
        "block.minecraft.stone": "Stone",
        "item.minecraft.apple": "Apple",
        "entity.minecraft.zombie": "Zombie",
        "gui.done": "Done",
        "language.code": "en_us",
        "block.minecraft.": "empty",
        "block.minecraft.banner.base.black": "Black Base",
        "item.minecraft.bundle.empty": "Empty",
        "entity.minecraft.tropical_fish.type.betty": "Betty",
      }),
    ).toEqual({
      blocks: { stone: "Stone" },
      items: { apple: "Apple" },
      entities: { zombie: "Zombie" },
    });
  });

  test("formats music disc titles without synthesizing wall banners", () => {
    expect(
      parseLanguageNames({
        "language.code": "en_us",
        "block.minecraft.black_banner": "Black Banner",
        "item.minecraft.black_dye": "Black Dye",
        "item.minecraft.music_disc_13": "Music Disc",
        "jukebox_song.minecraft.13": "C418 - 13",
        "item.minecraft.creeper_banner_pattern": "Banner Pattern",
        "item.minecraft.creeper_banner_pattern.new": "Creeper Charge Banner Pattern",
      }),
    ).toEqual({
      blocks: { black_banner: "Black Banner" },
      items: {
        black_dye: "Black Dye",
        music_disc_13: "Music Disc 13",
        creeper_banner_pattern: "Creeper Charge Banner Pattern",
      },
      entities: {},
    });
  });

  test("normalizes languages and filters requested ids", async () => {
    const version = "test-names-version";
    getExtractionCache().setLang(version, "en_us", {
      "block.minecraft.stone": "Stone",
      "block.minecraft.dirt": "Dirt",
      "item.minecraft.apple": "Apple",
    });
    getExtractionCache().setLang(version, "it_it", {
      "block.minecraft.stone": "Pietra",
      "item.minecraft.apple": "Mela",
    });

    const result = await extractNames({
      version,
      langs: ["EN_US", "it_it", "en_us"],
      ids: { blocks: ["stone"], items: ["apple", "missing"] },
    });

    expect(result).toEqual({
      version,
      languages: {
        en_us: {
          blocks: { stone: "Stone" },
          items: { apple: "Apple" },
          entities: {},
        },
        it_it: {
          blocks: { stone: "Pietra" },
          items: { apple: "Mela" },
          entities: {},
        },
      },
    });
  });

  test("rejects invalid language codes before resolving the version", async () => {
    await expect(extractNames({ version: "latest", langs: ["bad code"] })).rejects.toThrow("Invalid language code");
  });

  test("returns all parsed names without ids", async () => {
    const version = "test-names-all";
    getExtractionCache().setLang(version, "en_us", { "item.minecraft.apple": "Apple" });
    expect(await extractNames({ version, langs: ["en_us"] })).toEqual({
      version,
      languages: {
        en_us: { blocks: {}, items: { apple: "Apple" }, entities: {} },
      },
    });
  });
});

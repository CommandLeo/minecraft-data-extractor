import { describe, expect, test } from "bun:test";

import { resolveItemDisplayName } from "#features/items/parsers/item-id";

const lang = {
  "item.minecraft.music_disc_13": "Music Disc",
  "jukebox_song.minecraft.13": "C418 - 13",
  "item.minecraft.apple": "Apple",
};

describe("item display names", () => {
  test("appends the song title to music discs", () => {
    expect(resolveItemDisplayName("music_disc_13", lang)).toBe("Music Disc 13");
  });

  test("leaves other items alone", () => {
    expect(resolveItemDisplayName("apple", lang)).toBe("Apple");
  });

  test("fails instead of guessing a missing name", () => {
    expect(() => resolveItemDisplayName("missing", lang)).toThrow("has no display name");
  });
});

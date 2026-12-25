import { describe, expect, test } from "bun:test";

import { resolveItemDisplayName } from "#features/items/parsers/item-id";

const lang = {
  "item.minecraft.music_disc_13": "Music Disc",
  "jukebox_song.minecraft.13": "C418 - 13",
  "item.minecraft.apple": "Apple",
  "item.minecraft.bolt_armor_trim_smithing_template": "Smithing Template",
  "item.minecraft.bolt_armor_trim_smithing_template.new": "Bolt Armor Trim",
  "item.minecraft.creeper_banner_pattern": "Banner Pattern",
  "item.minecraft.creeper_banner_pattern.new": "Creeper Charge Banner Pattern",
  "item.minecraft.netherite_upgrade_smithing_template": "Smithing Template",
  "item.minecraft.netherite_upgrade_smithing_template.new": "Netherite Upgrade",
};

describe("item display names", () => {
  test("appends the song title to music discs", () => {
    expect(resolveItemDisplayName("music_disc_13", lang)).toBe("Music Disc 13");
  });

  test("prefers .new translation keys over generic base names", () => {
    expect(resolveItemDisplayName("bolt_armor_trim_smithing_template", lang)).toBe("Bolt Armor Trim");
    expect(resolveItemDisplayName("creeper_banner_pattern", lang)).toBe("Creeper Charge Banner Pattern");
    expect(resolveItemDisplayName("netherite_upgrade_smithing_template", lang)).toBe("Netherite Upgrade");
  });

  test("leaves other items alone", () => {
    expect(resolveItemDisplayName("apple", lang)).toBe("Apple");
  });

  test("fails instead of guessing a missing name", () => {
    expect(() => resolveItemDisplayName("missing", lang)).toThrow("has no display name");
  });
});

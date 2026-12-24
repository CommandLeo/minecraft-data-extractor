import { describe, expect, test } from "bun:test";

import type { ParsedEffect } from "#features/effects/parsers/effects";
import { resolvePotionName } from "#features/potions/names";
import { parseBasePotionColor, parsePotions } from "#features/potions/parsers/potions";
import { parseRegisteredFieldIds } from "#features/shared/id-constants";

const POTION_IDS_SOURCE = `
package net.minecraft.world.item.alchemy;
public class PotionIds {
   public static final ResourceKey<Potion> WATER = register("water");
   public static final ResourceKey<Potion> NIGHT_VISION = register("night_vision");
   public static final ResourceKey<Potion> SWIFTNESS = register("swiftness");
   public static final ResourceKey<Potion> STRONG_SWIFTNESS = register("strong_swiftness");
   public static final ResourceKey<Potion> TURTLE_MASTER = register("turtle_master");
}
`;

const MODERN_POTIONS_SOURCE = `
package net.minecraft.world.item.alchemy;
public class Potions {
   public static final Holder<Potion> WATER = register(PotionIds.WATER, new Potion("water"));
   public static final Holder<Potion> SWIFTNESS = register(PotionIds.SWIFTNESS, new Potion("swiftness", new MobEffectInstance(MobEffects.SPEED, 3600)));
   public static final Holder<Potion> STRONG_SWIFTNESS = register(
      PotionIds.STRONG_SWIFTNESS, new Potion("swiftness", new MobEffectInstance(MobEffects.SPEED, 1800, 1))
   );
   public static final Holder<Potion> TURTLE_MASTER = register(
      PotionIds.TURTLE_MASTER,
      new Potion(
         "turtle_master",
         new MobEffectInstance(MobEffects.SLOWNESS, 400, 3),
         new MobEffectInstance(MobEffects.RESISTANCE, 400, 2)
      )
   );
}
`;

const LEGACY_POTIONS_SOURCE = `
package net.minecraft.world.item.alchemy;
public class Potions {
   public static final Holder<Potion> NIGHT_VISION = register(
      PotionIds.NIGHT_VISION,
      new Potion("night_vision", new MobEffectInstance[]{new MobEffectInstance(MobEffects.NIGHT_VISION, 3600)})
   );
}
`;

function effect(fieldName: string, id: string, color: string): ParsedEffect {
  return {
    id,
    fieldName,
    implClass: "MobEffect",
    color,
    category: "beneficial",
    instantaneous: false,
    blendIn: null,
    blendOut: null,
    blendOutAdvance: null,
  };
}

const EFFECTS = new Map(
  [
    effect("SPEED", "speed", "#33ebff"),
    effect("SLOWNESS", "slowness", "#8bafe0"),
    effect("RESISTANCE", "resistance", "#9146f0"),
    effect("NIGHT_VISION", "night_vision", "#c2ff66"),
  ].map(entry => [entry.fieldName, entry]),
);

describe("potion parsing", () => {
  const potionIds = parseRegisteredFieldIds(POTION_IDS_SOURCE, "register");
  const potions = parsePotions(MODERN_POTIONS_SOURCE, { potionIds, effectsByField: EFFECTS });

  test("reads ids, suffixes and effects in registry order", () => {
    expect(potions.map(potion => potion.id)).toEqual(["water", "swiftness", "strong_swiftness", "turtle_master"]);
    expect(potions[0]).toMatchObject({ suffix: "water", effects: [] });
    expect(potions[1]).toMatchObject({
      suffix: "swiftness",
      effects: [{ effect: "minecraft:speed", duration: 3600, amplifier: 0 }],
    });
    expect(potions[2]).toMatchObject({
      effects: [{ effect: "minecraft:speed", duration: 1800, amplifier: 1 }],
    });
  });

  test("computes potion colors with amplifier weights and the base fallback", () => {
    expect(potions[0]!.color).toBe("#385dc6");
    expect(potions[1]!.color).toBe("#33ebff");
    expect(potions[2]!.color).toBe("#33ebff");
    expect(potions[3]!.color).toBe("#8d82e6");
  });

  test("reads the legacy array constructor layout", () => {
    const legacy = parsePotions(LEGACY_POTIONS_SOURCE, { potionIds, effectsByField: EFFECTS });
    expect(legacy).toEqual([
      {
        id: "night_vision",
        suffix: "night_vision",
        color: "#c2ff66",
        effects: [{ effect: "minecraft:night_vision", duration: 3600, amplifier: 0 }],
      },
    ]);
  });

  test("reads the default potion color from PotionContents", () => {
    expect(parseBasePotionColor(undefined)).toBe("#385dc6");
    expect(
      parseBasePotionColor(`
        public class PotionContents {
           public static final int BASE_POTION_COLOR = -13083194;
        }
      `),
    ).toBe("#385dc6");
    expect(
      parsePotions(MODERN_POTIONS_SOURCE, { potionIds, effectsByField: EFFECTS, baseColor: "#123456" })[0]!.color,
    ).toBe("#123456");
  });

  test("resolves localized item names by kind", () => {
    const lang = {
      "item.minecraft.potion.effect.swiftness": "Potion of Swiftness",
      "item.minecraft.tipped_arrow.effect.swiftness": "Arrow of Swiftness",
    };
    expect(resolvePotionName("potion", "swiftness", lang)).toBe("Potion of Swiftness");
    expect(resolvePotionName("tipped_arrow", "swiftness", lang)).toBe("Arrow of Swiftness");
  });
});

import { describe, expect, test } from "bun:test";

import { createConstantResolver } from "#features/blocks/parsers/constants";
import { parseAttributeModifiers, parseEffects, parseEffectSounds } from "#features/effects/parsers/effects";
import { parseRegisteredFieldIds } from "#features/shared/id-constants";

const CATEGORY_SOURCE = `
package net.minecraft.world.effect;
public enum MobEffectCategory {
   BENEFICIAL(ChatFormatting.BLUE),
   HARMFUL(ChatFormatting.RED),
   NEUTRAL(ChatFormatting.BLUE);
}
`;

const SOUND_EVENTS_SOURCE = `
package net.minecraft.sounds;
public class SoundEvents {
   public static final SoundEvent APPLY_EFFECT_BAD_OMEN = register("event.mob_effect.bad_omen");
}
`;

const MOB_EFFECTS_SOURCE = `
package net.minecraft.world.effect;
public class MobEffects {
   public static final Holder<MobEffect> SPEED = register(
      "speed",
      new MobEffect(MobEffectCategory.BENEFICIAL, 3402751)
         .addAttributeModifier(Attributes.MOVEMENT_SPEED, Identifier.withDefaultNamespace("effect.speed"), 0.2F, AttributeModifier.Operation.ADD_MULTIPLIED_TOTAL)
   );
   public static final Holder<MobEffect> INSTANT_HEALTH = register("instant_health", new HealOrHarmMobEffect(MobEffectCategory.BENEFICIAL, 16262179, false));
   public static final Holder<MobEffect> NAUSEA = register("nausea", new MobEffect(MobEffectCategory.HARMFUL, 5578058).setBlendDuration(150, 20, 60));
   public static final Holder<MobEffect> DARKNESS = register("darkness", new MobEffect(MobEffectCategory.HARMFUL, 2696993).setBlendDuration(22));
   public static final Holder<MobEffect> BAD_OMEN = register(
      "bad_omen", new BadOmenMobEffect(MobEffectCategory.NEUTRAL, 745784).withSoundOnAdded(SoundEvents.APPLY_EFFECT_BAD_OMEN)
   );
}
`;

const MODERN_MOB_EFFECTS_SOURCE = `
package net.minecraft.world.effect;
public class MobEffects {
   public static final Holder<MobEffect> SPEED = register(MobEffectIds.SPEED, new MobEffect(MobEffectCategory.BENEFICIAL, 3402751));
}
`;

const MODERN_MOB_EFFECT_IDS_SOURCE = `
package net.minecraft.world.effect;
public class MobEffectIds {
   public static final ResourceKey<MobEffect> SPEED = createKey("speed");
}
`;

const ATTRIBUTES_SOURCE = `
package net.minecraft.world.entity.ai.attributes;
public class Attributes {
   public static final Holder<Attribute> MOVEMENT_SPEED = register("movement_speed", new RangedAttribute("attribute.name.movement_speed", 0.1, 0.0, 1024.0));
   public static final Holder<Attribute> ATTACK_DAMAGE = register("attack_damage", new RangedAttribute("attribute.name.attack_damage", 2.0, 0.0, 2048.0));
}
`;

const ATTRIBUTE_MODIFIER_SOURCE = `
package net.minecraft.world.entity.ai.attributes;
public record AttributeModifier(Identifier id, double amount, AttributeModifier.Operation operation) {
   public enum Operation implements StringRepresentable {
      ADD_VALUE("add_value", 0),
      ADD_MULTIPLIED_BASE("add_multiplied_base", 1),
      ADD_MULTIPLIED_TOTAL("add_multiplied_total", 2);
   }
}
`;

describe("potion effect parsing", () => {
  const categories = createConstantResolver({ MobEffectCategory: CATEGORY_SOURCE });
  const effects = parseEffects(MOB_EFFECTS_SOURCE, {
    effectIds: new Map(),
    categories,
    isInstantaneous: implClass => implClass === "HealOrHarmMobEffect",
  });

  test("reads ids, colors, categories and flags in registry order", () => {
    expect(effects.map(effect => effect.id)).toEqual(["speed", "instant_health", "nausea", "darkness", "bad_omen"]);
    expect(effects[0]).toMatchObject({
      id: "speed",
      color: "#33ebff",
      category: "beneficial",
      instantaneous: false,
    });
    expect(effects[1]).toMatchObject({
      id: "instant_health",
      color: "#f82423",
      category: "beneficial",
      instantaneous: true,
    });
    expect(effects[4]).toMatchObject({
      id: "bad_omen",
      category: "neutral",
    });
  });

  test("reads added sounds separately", () => {
    const fieldIds = new Map(effects.map(effect => [effect.fieldName, effect.id]));
    const sounds = parseRegisteredFieldIds(SOUND_EVENTS_SOURCE, "register");
    expect(parseEffectSounds(MOB_EFFECTS_SOURCE, fieldIds, sounds)).toEqual(
      new Map([["bad_omen", "event.mob_effect.bad_omen"]]),
    );
  });

  test("reads blend durations", () => {
    expect(effects[0]).toMatchObject({ blendIn: null, blendOut: null, blendOutAdvance: null });
    expect(effects[2]).toMatchObject({ blendIn: 150, blendOut: 20, blendOutAdvance: 60 });
    expect(effects[3]).toMatchObject({ blendIn: 22, blendOut: 22, blendOutAdvance: 22 });
  });

  test("resolves ids from MobEffectIds constants in newer layouts", () => {
    const effectIds = parseRegisteredFieldIds(MODERN_MOB_EFFECT_IDS_SOURCE, "createKey");
    const modern = parseEffects(MODERN_MOB_EFFECTS_SOURCE, {
      effectIds,
      categories,
      isInstantaneous: () => false,
    });
    expect(modern).toHaveLength(1);
    expect(modern[0]).toMatchObject({ id: "speed", color: "#33ebff" });
  });

  test("reads attribute modifiers with resolved attribute and operation ids", () => {
    const fieldIds = new Map(effects.map(effect => [effect.fieldName, effect.id]));
    const attributes = parseRegisteredFieldIds(ATTRIBUTES_SOURCE, "register");
    const constants = createConstantResolver({ AttributeModifier: ATTRIBUTE_MODIFIER_SOURCE });
    const modifiers = parseAttributeModifiers(MOB_EFFECTS_SOURCE, {
      fieldIds,
      attributes,
      resolveOperation: field => constants.resolveField("AttributeModifier", field),
    });
    expect(modifiers.get("speed")).toEqual([
      {
        attribute: "minecraft:movement_speed",
        modifier: "minecraft:effect.speed",
        amount: 0.2,
        operation: "add_multiplied_total",
      },
    ]);
    expect(modifiers.get("instant_health")).toBeUndefined();
  });
});

import { UnsupportedFeature, type FeatureModule } from "#core/pipeline/module";
import { createConstantResolver } from "#features/blocks/parsers/constants";
import { parseAttributeModifiers } from "#features/effects/parsers/effects";
import { parseRegisteredFieldIds } from "#features/shared/id-constants";
import type { MobEffectData } from "#features/shared/mob-effects";
import type { EffectData } from "#types/effect";

export const effectAttributeModifiersModule: FeatureModule<EffectData> = {
  id: "effect.attribute-modifiers",
  group: "effect",
  properties: ["attributeModifiers"],
  requires: ["effect.registry", "shared.mob-effects"],
  classes: [
    { key: "attributes", names: ["net/minecraft/world/entity/ai/attributes/Attributes"] },
    { key: "attributeModifier", names: ["net/minecraft/world/entity/ai/attributes/AttributeModifier"] },
  ],
  create(ctx) {
    const source = ctx.source("mobEffects");
    if (!source) throw new UnsupportedFeature("MobEffects is unavailable");
    const attributes = parseRegisteredFieldIds(ctx.source("attributes"), "register");
    const constants = createConstantResolver({ AttributeModifier: ctx.source("attributeModifier") });
    const effects = ctx.data<MobEffectData>("shared.mob-effects");
    const modifiers = parseAttributeModifiers(source, {
      fieldIds: effects.fieldIds,
      attributes,
      resolveOperation: field => constants.resolveField("AttributeModifier", field),
    });
    return {
      apply(row, _ctx, { effect }) {
        row.attributeModifiers = modifiers.get(effect.id) ?? [];
      },
    };
  },
};

import type { FeatureModule } from "#core/pipeline/module";
import type { EffectData } from "#types/effect";

export const effectRegistryModule: FeatureModule<EffectData> = {
  id: "effect.registry",
  group: "effect",
  implicit: true,
  properties: ["id", "name", "color", "category", "instantaneous", "blendIn", "blendOut", "blendOutAdvance"],
  requires: ["shared.mob-effects"],
  create() {
    return {
      apply(row, _ctx, { effect }) {
        row.color = effect.color;
        row.category = effect.category;
        row.instantaneous = effect.instantaneous;
        row.blendIn = effect.blendIn;
        row.blendOut = effect.blendOut;
        row.blendOutAdvance = effect.blendOutAdvance;
      },
    };
  },
};

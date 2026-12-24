import { UnsupportedFeature, type FeatureModule } from "#core/pipeline/module";
import { parseEffectSounds } from "#features/effects/parsers/effects";
import { parseRegisteredFieldIds } from "#features/shared/id-constants";
import type { MobEffectData } from "#features/shared/mob-effects";
import type { EffectData } from "#types/effect";

export const effectSoundModule: FeatureModule<EffectData> = {
  id: "effect.sound",
  group: "effect",
  properties: ["soundOnAdded"],
  requires: ["effect.registry", "shared.mob-effects"],
  classes: [{ key: "soundEvents", names: ["net/minecraft/sounds/SoundEvents"], optional: true }],
  create(ctx) {
    const source = ctx.source("mobEffects");
    if (!source) throw new UnsupportedFeature("MobEffects is unavailable");
    const sounds = parseRegisteredFieldIds(ctx.source("soundEvents"), "register");
    const effects = ctx.data<MobEffectData>("shared.mob-effects");
    const soundByEffect = parseEffectSounds(source, effects.fieldIds, sounds);
    return {
      apply(row, _ctx, { effect }) {
        row.soundOnAdded = soundByEffect.get(effect.id) ?? null;
      },
    };
  },
};

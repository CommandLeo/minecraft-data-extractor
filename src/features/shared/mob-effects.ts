import { getClassHierarchy } from "#core/classfile";
import { UnsupportedFeature, type FeatureModule } from "#core/pipeline/module";
import { createConstantResolver } from "#features/blocks/parsers/constants";
import { parseEffects, type ParsedEffect } from "#features/effects/parsers/effects";
import { parseRegisteredFieldIds } from "#features/shared/id-constants";

const EFFECT_PACKAGE = "net/minecraft/world/effect/";
const INSTANTANEOUS_EFFECT = `${EFFECT_PACKAGE}InstantaneousMobEffect`;

export interface MobEffectData {
  effects: ParsedEffect[];
  /** MobEffects field name to effect id, used by modules parsing registration chains. */
  fieldIds: Map<string, string>;
  byField: Map<string, ParsedEffect>;
}

export const mobEffectModule: FeatureModule<any> = {
  id: "shared.mob-effects",
  group: "shared",
  properties: [],
  classes: [
    { key: "mobEffects", names: [`${EFFECT_PACKAGE}MobEffects`] },
    { key: "mobEffectIds", names: [`${EFFECT_PACKAGE}MobEffectIds`], optional: true },
    { key: "mobEffectCategory", names: [`${EFFECT_PACKAGE}MobEffectCategory`] },
  ],
  create(ctx) {
    const source = ctx.source("mobEffects");
    if (!source) throw new UnsupportedFeature("MobEffects is unavailable");

    const effectIds = parseRegisteredFieldIds(ctx.source("mobEffectIds"), "createKey");
    const categories = createConstantResolver({ MobEffectCategory: ctx.source("mobEffectCategory") });
    const hierarchy = getClassHierarchy(ctx.zip, EFFECT_PACKAGE);
    const isInstantaneous = (implClass: string) => {
      const internal = hierarchy.internalName(implClass);
      return internal ? hierarchy.extendsClass(internal, INSTANTANEOUS_EFFECT) : false;
    };

    const effects = parseEffects(source, { effectIds, categories, isInstantaneous });
    if (effects.length === 0) throw new UnsupportedFeature("MobEffects has no effects");

    const data: MobEffectData = {
      effects,
      fieldIds: new Map(effects.map(effect => [effect.fieldName, effect.id])),
      byField: new Map(effects.map(effect => [effect.fieldName, effect])),
    };
    return { data };
  },
};

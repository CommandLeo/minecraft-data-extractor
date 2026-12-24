import { UnsupportedFeature, type FeatureModule } from "#core/pipeline/module";
import { resolvePotionName } from "#features/potions/names";
import { parseBasePotionColor, parsePotions } from "#features/potions/parsers/potions";
import type { PotionRegistryData } from "#features/potions/types";
import { parseRegisteredFieldIds } from "#features/shared/id-constants";
import type { MobEffectData } from "#features/shared/mob-effects";
import type { PotionData } from "#types/potion";

export const potionRegistryModule: FeatureModule<PotionData> = {
  id: "potion.registry",
  group: "potion",
  implicit: true,
  properties: ["id", "name", "splashName", "lingeringName", "tippedArrowName", "color", "effects"],
  requires: ["shared.mob-effects"],
  classes: [
    { key: "potions", names: ["net/minecraft/world/item/alchemy/Potions"] },
    { key: "potionIds", names: ["net/minecraft/world/item/alchemy/PotionIds"] },
    { key: "potionContents", names: ["net/minecraft/world/item/alchemy/PotionContents"], optional: true },
  ],
  create(ctx) {
    const source = ctx.source("potions");
    if (!source) throw new UnsupportedFeature("Potions is unavailable");
    const potionIds = parseRegisteredFieldIds(ctx.source("potionIds"), "register");
    const effects = ctx.data<MobEffectData>("shared.mob-effects");
    const baseColor = parseBasePotionColor(ctx.source("potionContents"));
    const potions = parsePotions(source, { potionIds, effectsByField: effects.byField, baseColor });
    if (potions.length === 0) throw new UnsupportedFeature("Potions has no potions");
    return {
      data: { potions } satisfies PotionRegistryData,
      apply(row, moduleCtx, { potion }) {
        row.splashName = resolvePotionName("splash_potion", potion.suffix, moduleCtx.lang);
        row.lingeringName = resolvePotionName("lingering_potion", potion.suffix, moduleCtx.lang);
        row.tippedArrowName = resolvePotionName("tipped_arrow", potion.suffix, moduleCtx.lang);
        row.color = potion.color;
        row.effects = potion.effects;
      },
    };
  },
};

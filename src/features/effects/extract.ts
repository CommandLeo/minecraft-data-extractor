import { formatCount, printDetail } from "#core/log";
import type { FeatureModule, ModuleContext, ModuleImpl } from "#core/pipeline/module";
import type { MobEffectData } from "#features/shared/mob-effects";
import type { EffectData } from "#types/effect";

import { effectAttributeModifiersModule } from "./modules/attribute-modifiers.ts";
import { effectRegistryModule } from "./modules/registry.ts";
import { effectSoundModule } from "./modules/sound.ts";
import type { EffectRowState } from "./types.ts";

export const effectModules: FeatureModule<EffectData>[] = [
  effectRegistryModule,
  effectAttributeModifiersModule,
  effectSoundModule,
];

function resolveEffectDisplayName(id: string, lang: Record<string, string>): string {
  const name = lang[`effect.minecraft.${id}`];
  if (!name) throw new Error(`Effect ${id} has no display name`);
  return name;
}

export function extractEffectRows(
  ctx: ModuleContext,
  impls: Map<string, ModuleImpl<EffectData, EffectRowState>>,
): EffectData[] {
  const effects = ctx.data<MobEffectData>("shared.mob-effects").effects;
  const implList = [...impls.values()];
  const rows: EffectData[] = [];
  printDetail(`extracting ${formatCount(effects.length)} effects`, 2);
  const progress = ctx.progress(effects.length, "effects");
  try {
    for (const effect of effects) {
      progress.update(rows.length, effect.id);
      const row: EffectData = {
        id: `minecraft:${effect.id}`,
        name: resolveEffectDisplayName(effect.id, ctx.lang),
      };
      const state: EffectRowState = { effect };
      for (const impl of implList) impl.apply?.(row, ctx, state);
      rows.push(row);
      progress.update(rows.length, effect.id);
    }
    progress.done();
  } finally {
    progress.close();
  }
  return rows;
}

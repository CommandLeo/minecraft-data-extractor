import { formatCount, printDetail } from "#core/log";
import type { FeatureModule, ModuleContext, ModuleImpl } from "#core/pipeline/module";
import { resolvePotionName } from "#features/potions/names";
import type { PotionRegistryData, PotionRowState } from "#features/potions/types";
import type { PotionData } from "#types/potion";

import { potionRegistryModule } from "./modules/registry.ts";

export const potionModules: FeatureModule<PotionData>[] = [potionRegistryModule];

export function extractPotionRows(
  ctx: ModuleContext,
  impls: Map<string, ModuleImpl<PotionData, PotionRowState>>,
): PotionData[] {
  const potions = ctx.data<PotionRegistryData>("potion.registry").potions;
  const implList = [...impls.values()];
  const rows: PotionData[] = [];
  printDetail(`extracting ${formatCount(potions.length)} potions`, 2);
  const progress = ctx.progress(potions.length, "potions");
  try {
    for (const potion of potions) {
      progress.update(rows.length, potion.id);
      const row: PotionData = {
        id: `minecraft:${potion.id}`,
        name: resolvePotionName("potion", potion.suffix, ctx.lang),
      };
      const state: PotionRowState = { potion };
      for (const impl of implList) impl.apply?.(row, ctx, state);
      rows.push(row);
      progress.update(rows.length, potion.id);
    }
    progress.done();
  } finally {
    progress.close();
  }
  return rows;
}

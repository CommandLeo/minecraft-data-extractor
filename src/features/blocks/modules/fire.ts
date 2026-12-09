import { UnsupportedFeature, type FeatureModule } from "#core/pipeline/module";
import { type BlockRegistryData } from "#features/blocks/modules/registry";
import { parseFireOdds } from "#features/blocks/parsers/fire";
import type { BlockModuleImpl } from "#features/blocks/types";
import type { DyeColorData } from "#features/shared/dye-colors";
import type { BlockData } from "#types/block";

export const fireModule: FeatureModule<BlockData> = {
  id: "block.fire",
  group: "block",
  properties: ["igniteOdds", "burnOdds"],
  requires: ["block.registry", "shared.dye-colors"],
  classes: [{ key: "fire", names: ["net/minecraft/world/level/block/FireBlock"] }],
  create(ctx) {
    const odds = parseFireOdds(
      ctx.source("fire"),
      ctx.source("blocks"),
      ctx.data<DyeColorData>("shared.dye-colors").colors,
      ctx.data<BlockRegistryData>("block.registry").blockIds,
    );
    if (odds.size === 0) throw new UnsupportedFeature("FireBlock.bootStrap() has no setFlammable calls");

    const impl: BlockModuleImpl = {
      apply(row, _ctx, { candidate }) {
        const value = odds.get(candidate.blockId);
        row.igniteOdds = value?.igniteOdds ?? 0;
        row.burnOdds = value?.burnOdds ?? 0;
      },
    };
    return impl;
  },
};

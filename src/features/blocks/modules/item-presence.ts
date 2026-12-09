import type { FeatureModule } from "#core/pipeline/module";
import type { BlockModuleImpl } from "#features/blocks/types";
import type { DyeColorData } from "#features/shared/dye-colors";
import { parseBlockItemIds } from "#features/shared/id-constants";
import type { WeatheringPrefixData } from "#features/shared/weathering-prefixes";
import type { BlockData } from "#types/block";

export const blockItemPresenceModule: FeatureModule<BlockData> = {
  id: "block.item-presence",
  group: "block",
  properties: ["existsAsItem"],
  requires: ["shared.dye-colors", "shared.weathering-prefixes"],
  classes: [{ key: "blockItemIds", names: ["net/minecraft/references/BlockItemIds"] }],
  create(ctx) {
    const ids = parseBlockItemIds(ctx.source("blockItemIds"), {
      colors: ctx.data<DyeColorData>("shared.dye-colors").colors,
      weathering: ctx.data<WeatheringPrefixData>("shared.weathering-prefixes"),
    });
    const impl: BlockModuleImpl = {
      apply(row, _ctx, { candidate }) {
        row.existsAsItem = ids.expandedBlocks.has(candidate.blockId);
      },
    };
    return impl;
  },
};

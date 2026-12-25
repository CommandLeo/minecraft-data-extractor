import { formatCount, printStep } from "#core/log";
import type { FeatureModule } from "#core/pipeline/module";
import { blockModules, extractBlockRows } from "#features/blocks/extract";
import { BLOCK_FIELD_ORDER, BLOCK_PROPERTIES } from "#features/blocks/properties";
import type { BlockRowState } from "#features/blocks/types";
import { blockLootTablesModule } from "#features/shared/block-loot-tables";
import { blockTagModule } from "#features/shared/block-tags";
import { collisionShapesClassModule } from "#features/shared/collision-shapes";
import { dyeColorModule } from "#features/shared/dye-colors";
import { structuresModule } from "#features/shared/structures";
import { tagIdModule } from "#features/shared/tag-ids";
import { weatheringPrefixModule } from "#features/shared/weathering-prefixes";
import { worldgenModule } from "#features/shared/worldgen";
import type { BlockData, BlockExtractResult } from "#types/block";
import type { ExtractOptions } from "#types/extract";

import { createRowDomain, runExtract, writeExtractOutput } from "../../extract-core.ts";

const blockRunModules = [
  collisionShapesClassModule,
  dyeColorModule,
  weatheringPrefixModule,
  blockTagModule,
  blockLootTablesModule,
  structuresModule,
  worldgenModule,
  tagIdModule,
  ...blockModules,
] as FeatureModule<BlockData>[];

export const blockDomain = createRowDomain<BlockData, BlockRowState, "blocks">({
  target: "blocks",
  title: "Minecraft Blocks",
  label: "blocks",
  modules: blockRunModules,
  registryModule: "block.registry",
  fieldOrder: BLOCK_FIELD_ORDER,
  propertyTable: BLOCK_PROPERTIES,
  extractRows: extractBlockRows,
});

export async function extractBlocks(options: ExtractOptions = {}): Promise<BlockExtractResult> {
  const result = await runExtract([blockDomain], ["blocks"], options);
  const blocks = result.data.blocks;
  if (!options.listFeatures) {
    printStep("result", `${formatCount(blocks.length)} blocks · ${result.features.length} features`);
    writeExtractOutput(options, blocks, result.version);
  }
  return {
    version: result.version,
    data: blocks,
    features: result.features,
    skipped: result.skipped,
  };
}

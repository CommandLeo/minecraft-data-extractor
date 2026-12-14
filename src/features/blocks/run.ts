import { configureLogFromOptions, formatCount, printSection, printStep } from "#core/log";
import { writeOutput } from "#core/output";
import type { FeatureModule } from "#core/pipeline/module";
import { featureList, runPipeline } from "#core/pipeline/runner";
import { blockModules, extractBlockRows } from "#features/blocks/extract";
import { BLOCK_FIELD_ORDER, BLOCK_PROPERTIES } from "#features/blocks/properties";
import type { BlockRowState } from "#features/blocks/types";
import { blockLootTablesModule } from "#features/shared/block-loot-tables";
import { blockTagModule } from "#features/shared/block-tags";
import { collisionShapesClassModule } from "#features/shared/collision-shapes";
import { dyeColorModule } from "#features/shared/dye-colors";
import { mapColorPaletteModule } from "#features/shared/map-colors";
import { structuresModule } from "#features/shared/structures";
import { tagIdModule } from "#features/shared/tag-ids";
import { weatheringPrefixModule } from "#features/shared/weathering-prefixes";
import { worldgenModule } from "#features/shared/worldgen";
import type { BlockData, BlockExtractResult } from "#types/block";
import type { ExtractOptions } from "#types/extract";

export const blockRunModules = [
  collisionShapesClassModule,
  dyeColorModule,
  weatheringPrefixModule,
  blockTagModule,
  blockLootTablesModule,
  structuresModule,
  worldgenModule,
  tagIdModule,
  mapColorPaletteModule,
  ...blockModules,
] as FeatureModule<BlockData>[];

export async function extractBlocks(options: ExtractOptions = {}): Promise<BlockExtractResult> {
  configureLogFromOptions(options);
  if (options.listFeatures) {
    return {
      ...featureList(blockRunModules),
      data: { blocks: [], mapColors: {} },
    };
  }

  const result = await runPipeline<BlockData, BlockRowState>({
    title: "Minecraft Blocks",
    modules: blockRunModules,
    selection: { only: options.only, enable: options.enable, disable: options.disable },
    version: options.version,
    cacheDir: options.cacheDir,
    lang: options.lang,
    namespacedIds: options.namespacedIds,
    baseFields: ["id", "name"],
    registryModule: "block.registry",
    fieldOrder: BLOCK_FIELD_ORDER,
    propertyTable: BLOCK_PROPERTIES,
    extract: (ctx, impls) => extractBlockRows(ctx, impls),
  });

  const blocks = result.rows as BlockData[];
  const mapColors = (result.moduleData.get("shared.map-colors") ?? {}) as Record<string, string>;
  printStep("result", `${formatCount(blocks.length)} blocks · ${result.enabled.size} features`);

  if (options.outputPath) {
    const file = writeOutput(options.outputPath, blocks, result.version);
    printSection("Output");
    printStep("file", file);
  }
  return {
    version: result.version,
    data: { blocks, mapColors },
    features: [...result.enabled],
    skipped: Object.fromEntries(result.skipped),
  };
}

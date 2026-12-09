import { clearParseCache } from "#core/java";
import { configureLogFromOptions, formatCount, printSection, printStep, printWarning } from "#core/log";
import { writeOutput } from "#core/output";
import { scopeSelection, type FeatureModule, type FeatureSelection, type ModuleImpl } from "#core/pipeline/module";
import { featureList, preparePipeline, projectRows } from "#core/pipeline/runner";
import { extractBlockRows } from "#features/blocks/extract";
import { BLOCK_FIELD_ORDER, BLOCK_PROPERTIES } from "#features/blocks/properties";
import { blockRunModules } from "#features/blocks/run";
import type { BlockRowState } from "#features/blocks/types";
import { extractEntityRows } from "#features/entities/extract";
import { ENTITY_FIELD_ORDER, ENTITY_PROPERTIES } from "#features/entities/properties";
import { entityRunModules } from "#features/entities/run";
import type { EntityRowState } from "#features/entities/types";
import { extractItemRows } from "#features/items/extract";
import { ITEM_FIELD_ORDER, ITEM_PROPERTIES } from "#features/items/properties";
import { itemRunModules } from "#features/items/run";
import type { ItemEvalState } from "#features/items/types";
import type { BlockData } from "#types/block";
import type { EntityData } from "#types/entity";
import type { ExtractAllResult, ExtractOptions } from "#types/extract";
import type { ItemData } from "#types/item";

const allModules = uniqueModules([
  ...itemRunModules,
  ...blockRunModules,
  ...entityRunModules,
] as unknown as FeatureModule<unknown>[]);

export async function extractAll(options: ExtractOptions = {}): Promise<ExtractAllResult> {
  configureLogFromOptions(options);
  const { outputPath, ...common } = options;

  const data: ExtractAllResult["data"] = { blocks: [], items: [], entities: [], mapColors: {} };

  if (common.listFeatures) {
    featureList(allModules);
    return { version: "", data };
  }

  const blockSelection = scopeSelection(blockRunModules, common, allModules);
  const itemSelection = scopeSelection(itemRunModules, common, allModules);
  const entitySelection = scopeSelection(entityRunModules, common, allModules);

  const modules = uniqueModules([
    ...(blockSelection ? blockRunModules : []),
    ...(itemSelection ? itemRunModules : []),
    ...(entitySelection ? entityRunModules : []),
  ] as unknown as FeatureModule<unknown>[]);

  const setup = await preparePipeline<unknown, unknown>({
    title: "Minecraft Data",
    modules,
    selection: mergeSelection(blockSelection, itemSelection, entitySelection),
    version: common.version,
    cacheDir: common.cacheDir,
    lang: common.lang,
    baseFields: ["id", "name"],
  });

  const hasBlocks = blockSelection !== null && setup.enabled.has("block.registry");
  const hasItems = itemSelection !== null && setup.enabled.has("item.registry");
  const hasEntities = entitySelection !== null && setup.enabled.has("entity.registry");

  try {
    if (hasBlocks || hasItems || hasEntities) printSection("Extraction");
    if (blockSelection && !hasBlocks) {
      printWarning("registry 'block.registry' is unavailable; no blocks extracted");
    }
    if (itemSelection && !hasItems) {
      printWarning("registry 'item.registry' is unavailable; no items extracted");
    }
    if (entitySelection && !hasEntities) {
      printWarning("registry 'entity.registry' is unavailable; no entities extracted");
    }

    if (hasBlocks) {
      const rows = extractBlockRows(setup.ctx, pickImpls<BlockData, BlockRowState>(setup.impls, blockRunModules));
      data.blocks = projectRows(
        rows,
        blockRunModules,
        setup.enabled,
        ["id", "name"],
        BLOCK_FIELD_ORDER,
        BLOCK_PROPERTIES,
        common.namespacedIds ?? false,
      ) as BlockData[];
    }
    if (hasItems) {
      const rows = extractItemRows(setup.ctx, pickImpls<ItemData, ItemEvalState>(setup.impls, itemRunModules));
      data.items = projectRows(
        rows,
        itemRunModules,
        setup.enabled,
        ["id", "name"],
        ITEM_FIELD_ORDER,
        ITEM_PROPERTIES,
        common.namespacedIds ?? false,
      ) as ItemData[];
    }
    if (hasEntities) {
      const rows = extractEntityRows(setup.ctx, pickImpls<EntityData, EntityRowState>(setup.impls, entityRunModules));
      data.entities = projectRows(
        rows,
        entityRunModules,
        setup.enabled,
        ["id", "name"],
        ENTITY_FIELD_ORDER,
        ENTITY_PROPERTIES,
        common.namespacedIds ?? false,
      ) as EntityData[];
    }
    data.mapColors = (setup.moduleData.get("shared.map-colors") ?? {}) as Record<string, string>;
  } finally {
    setup.zip.close?.();
    clearParseCache();
  }

  printStep(
    "result",
    `${formatCount(data.blocks.length)} blocks · ${formatCount(data.items.length)} items · ${formatCount(data.entities.length)} entities`,
  );

  if (outputPath) {
    const file = writeOutput(outputPath, data, setup.version);
    printSection("Output");
    printStep("file", file);
  }

  return { version: setup.version, data };
}

function uniqueModules(modules: FeatureModule<unknown>[]): FeatureModule<unknown>[] {
  const seen = new Set<string>();
  return modules.filter(module => {
    if (seen.has(module.id)) return false;
    seen.add(module.id);
    return true;
  });
}

function mergeSelection(...selections: Array<FeatureSelection | null>): FeatureSelection {
  const merge = (key: keyof FeatureSelection): string | undefined => {
    const ids = new Set<string>();
    for (const selection of selections) {
      for (const id of (selection?.[key] ?? "").split(",")) {
        const trimmed = id.trim();
        if (trimmed) ids.add(trimmed);
      }
    }
    return ids.size > 0 ? [...ids].join(",") : undefined;
  };
  return { only: merge("only"), enable: merge("enable"), disable: merge("disable") };
}

function pickImpls<Row, State>(
  impls: Map<string, ModuleImpl<unknown, unknown>>,
  modules: FeatureModule<Row>[],
): Map<string, ModuleImpl<Row, State>> {
  const ids = new Set(modules.map(module => module.id));
  return new Map([...impls].filter(([id]) => ids.has(id))) as unknown as Map<string, ModuleImpl<Row, State>>;
}

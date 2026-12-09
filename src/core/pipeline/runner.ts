import { getExtractionCache } from "#core/cache";
import { getClassHierarchy, type ClassHierarchy } from "#core/classfile";
import { extractGameDataVersion } from "#core/jar";
import { clearParseCache } from "#core/java";
import {
  formatCount,
  printFeatureGroups,
  printHeader,
  printMeta,
  printRows,
  printSection,
  printStep,
  printSubsection,
  printWarning,
} from "#core/log";
import { startProgress } from "#core/progress";
import { stripMinecraftNamespaces } from "#core/tags";
import { readLangMap, decompileMinecraftClasses } from "#minecraft/decompiler";
import { downloadLanguageMap, downloadMinecraftVersion, resolveVersionId } from "#minecraft/downloader";
import type { FeatureInfo } from "#types/extract";

import {
  resolveClasses,
  selectModules,
  UnsupportedFeature,
  type FeatureModule,
  type FeatureSelection,
  type ModuleContext,
  type ModuleImpl,
} from "./module.ts";
import type { PropertyKind, PropertyTable } from "./property.ts";

interface PipelineSetupOptions<Row> {
  title: string;
  modules: FeatureModule<Row>[];
  selection: FeatureSelection;
  version?: string;
  cacheDir?: string;
  lang?: string;
  baseFields: readonly string[];
}

interface PipelineSetup<Row, State = unknown> {
  version: string;
  ctx: ModuleContext;
  impls: Map<string, ModuleImpl<Row, State>>;
  enabled: Set<string>;
  skipped: Map<string, string>;
  moduleData: Map<string, unknown>;
  zip: ModuleContext["zip"];
}

interface PipelineOptions<Row, State = unknown> extends PipelineSetupOptions<Row> {
  fieldOrder: readonly (keyof Row)[];
  /** Metadata for every output field; modules list only the ids they write. */
  propertyTable: PropertyTable<Row>;
  /** Keep the default `minecraft:` namespace on id-bearing fields. */
  namespacedIds?: boolean;
  registryModule?: string;
  extract(ctx: ModuleContext, impls: Map<string, ModuleImpl<Row, State>>, enabled: Set<string>): Row[] | Promise<Row[]>;
}

interface PipelineResult<Row> {
  rows: Partial<Row>[];
  version: string;
  enabled: Set<string>;
  skipped: Map<string, string>;
  moduleData: Map<string, unknown>;
}

/** Downloads, resolves and decompiles every selected module without running a domain extractor. */
export async function preparePipeline<Row, State = unknown>(
  options: PipelineSetupOptions<Row>,
): Promise<PipelineSetup<Row, State>> {
  const cacheDir = options.cacheDir;
  let selected = selectModules(options.modules, options.selection);
  const version = await resolveVersionId(options.version, cacheDir);
  printHeader(options.title, version);
  const propertyCount = new Set([...options.baseFields, ...selected.flatMap(module => module.properties.map(String))])
    .size;
  printMeta([
    ["cache", getExtractionCache(cacheDir).dir ?? "(memory)"],
    ["features", `${selected.length} enabled`],
    ["properties", String(propertyCount)],
  ]);
  printFeatureGroups(selected);
  const { zip } = await downloadMinecraftVersion(version, cacheDir);
  try {
    const dataVersion = extractGameDataVersion(zip);
    printStep("data", formatCount(dataVersion));
    const language = (options.lang ?? "en_us").toLowerCase();
    if (!/^[a-z0-9_]+$/.test(language)) {
      throw new Error(`Invalid language code '${options.lang}'. Expected a code such as en_us.`);
    }
    const lang = readLangMap(zip, language) ?? (await downloadLanguageMap(version, language, cacheDir));
    printSection("Language");
    printStep(language, `${formatCount(Object.keys(lang).length)} keys`);

    const skipped = new Map<string, string>();
    const dropWithDependents = (moduleId: string, reason: string) => {
      if (skipped.has(moduleId)) return;
      skipped.set(moduleId, reason);
      let changed = true;
      while (changed) {
        changed = false;
        for (const module of selected) {
          if (skipped.has(module.id)) continue;
          const missing = (module.requires ?? []).find(required => skipped.has(required));
          if (!missing) continue;
          skipped.set(module.id, `requires ${missing}`);
          changed = true;
        }
      }
    };

    let resolved = resolveClasses(zip, selected as unknown as FeatureModule<unknown>[], dataVersion);
    for (const [moduleId, classes] of resolved.missing) {
      dropWithDependents(moduleId, `missing classes: ${classes.join(", ")}`);
    }
    selected = selected.filter(module => !skipped.has(module.id));
    resolved = resolveClasses(zip, selected as unknown as FeatureModule<unknown>[], dataVersion);

    const sources = await decompileMinecraftClasses(zip, [...resolved.names.values()], version, cacheDir);
    const byKey = new Map<string, string>();
    for (const [key, name] of resolved.names) byKey.set(key, name);

    const dataMap = new Map<string, unknown>();
    let classHierarchy: ClassHierarchy | undefined;

    const ctx: ModuleContext = {
      version,
      dataVersion,
      cacheDir,
      zip,
      lang,
      get classHierarchy() {
        return (classHierarchy ??= getClassHierarchy(zip, "net/minecraft/world/level/block/"));
      },
      source(key: string): string | undefined {
        const name = byKey.get(key);
        return name ? sources[name] : undefined;
      },
      data<T>(moduleId: string): T {
        if (!dataMap.has(moduleId)) {
          throw new Error(`Feature '${moduleId}' did not provide data (is it enabled?)`);
        }
        return dataMap.get(moduleId) as T;
      },
      progress(total, unit) {
        return startProgress({ stage: "extract", total, unit });
      },
    };

    const impls = new Map<string, ModuleImpl<Row, State>>();
    for (const module of selected) {
      if ((module.requires ?? []).some(required => skipped.has(required))) {
        skipped.set(module.id, "requires a skipped feature");
        continue;
      }
      try {
        const impl = module.create(ctx);
        impls.set(module.id, impl);
        if (impl.data !== undefined) dataMap.set(module.id, impl.data);
      } catch (error) {
        if (error instanceof UnsupportedFeature) {
          dropWithDependents(module.id, error.message);
        } else {
          throw error;
        }
      }
    }

    for (const moduleId of skipped.keys()) impls.delete(moduleId);
    const enabled = new Set(impls.keys());
    for (const [moduleId, reason] of skipped) printWarning(`skipped ${moduleId}: ${reason}`);

    return { version, ctx, impls, enabled, skipped, moduleData: dataMap, zip };
  } catch (error) {
    zip.close?.();
    clearParseCache();
    throw error;
  }
}

export async function runPipeline<Row, State = unknown>(
  options: PipelineOptions<Row, State>,
): Promise<PipelineResult<Row>> {
  const setup = await preparePipeline<Row, State>(options);
  if (options.registryModule && !setup.enabled.has(options.registryModule)) {
    printWarning(`registry '${options.registryModule}' is unavailable; nothing extracted`);
    setup.zip.close?.();
    clearParseCache();
    return {
      rows: [],
      version: setup.version,
      enabled: setup.enabled,
      skipped: setup.skipped,
      moduleData: setup.moduleData,
    };
  }
  if (options.registryModule) printSection("Extraction");
  try {
    const rows = await options.extract(setup.ctx, setup.impls, setup.enabled);
    const rowsOut = projectRows(
      rows,
      options.modules,
      setup.enabled,
      options.baseFields,
      options.fieldOrder,
      options.propertyTable,
      options.namespacedIds ?? false,
    );
    return {
      rows: rowsOut,
      version: setup.version,
      enabled: setup.enabled,
      skipped: setup.skipped,
      moduleData: setup.moduleData,
    };
  } finally {
    setup.zip.close?.();
    clearParseCache();
  }
}

export function projectRows<Row>(
  rows: Row[],
  modules: FeatureModule<Row>[],
  enabled: Set<string>,
  baseFields: readonly string[],
  fieldOrder: readonly (keyof Row)[],
  propertyTable: PropertyTable<Row>,
  namespacedIds = false,
): Partial<Row>[] {
  const written = new Set<string>([
    ...baseFields,
    ...modules.flatMap(module => (enabled.has(module.id) ? module.properties.map(String) : [])),
  ]);
  const nullable = new Map<string, PropertyKind>();
  for (const module of modules) {
    if (!enabled.has(module.id)) continue;
    for (const id of module.properties) {
      const property = propertyTable[id];
      if (!property) throw new Error(`feature '${module.id}' writes unknown property '${String(id)}'`);
      if (property.nullable) nullable.set(String(id), property.kind);
    }
  }
  const idFields = new Set(Object.keys(propertyTable).filter(name => propertyTable[name as keyof Row]?.ids));
  return rows.map(row => projectRow(row, written, nullable, fieldOrder, idFields, namespacedIds));
}

function projectRow<Row>(
  row: Row,
  written: Set<string>,
  nullable: ReadonlyMap<string, PropertyKind>,
  fieldOrder: readonly (keyof Row)[],
  idFields: ReadonlySet<string>,
  namespacedIds: boolean,
): Partial<Row> {
  const out: Partial<Row> = {};
  const record = row as Record<string, unknown>;
  const format = (name: string, value: unknown): unknown =>
    !namespacedIds && idFields.has(name) ? stripMinecraftNamespaces(value) : value;
  for (const key of fieldOrder) {
    const name = String(key);
    if (!written.has(name)) continue;
    const value = record[name];
    if (value !== undefined) {
      (out as Record<string, unknown>)[name] = format(name, value);
      continue;
    }
    const kind = nullable.get(name);
    if (!kind) continue;
    (out as Record<string, unknown>)[name] = kind === "string[]" || kind === "number[]" ? [] : null;
  }
  for (const [key, value] of Object.entries(record)) {
    if (key in out || !written.has(key) || value === undefined) continue;
    (out as Record<string, unknown>)[key] = format(key, value);
  }
  return out;
}

export function featureList<Row>(modules: FeatureModule<Row>[]): {
  version: string;
  features: string[];
  skipped: Record<string, string>;
} {
  return { version: "", features: listFeatures(modules).map(feature => feature.id), skipped: {} };
}

function listFeatures<Row>(modules: FeatureModule<Row>[]): FeatureInfo[] {
  printSection("Features");
  const infos = [...modules]
    .toSorted((a, b) => a.id.localeCompare(b.id))
    .map(module => ({
      id: module.id,
      group: module.group,
      writes: module.properties.map(String),
      requires: [...(module.requires ?? [])],
    }));
  for (const info of infos) {
    printSubsection(info.id);
    const rows: Array<[string, string]> = [];
    if (info.writes.length > 0) rows.push(["writes", info.writes.join(", ")]);
    if (info.requires.length > 0) rows.push(["requires", info.requires.join(", ")]);
    printRows(rows, 4, 8);
  }
  return infos;
}

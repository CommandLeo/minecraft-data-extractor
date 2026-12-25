import { clearParseCache } from "#core/java";
import { configureLogFromOptions, printSection, printStep, printWarning } from "#core/log";
import { writeOutput } from "#core/output";
import {
  scopeSelection,
  type FeatureModule,
  type FeatureSelection,
  type ModuleContext,
  type ModuleImpl,
} from "#core/pipeline/module";
import type { PropertyTable } from "#core/pipeline/property";
import { featureList, preparePipeline, projectRows } from "#core/pipeline/runner";
import {
  EXTRACT_TARGETS,
  type ExtractManyResult,
  type ExtractOptions,
  type ExtractSelectedData,
  type ExtractTarget,
  type ExtractTargetMap,
} from "#types/extract";

export interface ExtractDomainContext {
  ctx: ModuleContext;
  impls: Map<string, ModuleImpl<unknown, unknown>>;
  enabled: Set<string>;
  moduleData: Map<string, unknown>;
}

export interface ExtractDomain<K extends ExtractTarget = ExtractTarget> {
  target: K;
  title: string;
  label: string;
  modules: FeatureModule<any>[];
  registryModule?: string;
  requiredModule?: string;
  baseFields: readonly string[];
  extract(context: ExtractDomainContext, namespacedIds: boolean): ExtractTargetMap[K] | Promise<ExtractTargetMap[K]>;
}

interface RowDomainConfig<Row, State, K extends ExtractTarget> {
  target: K;
  title: string;
  label: string;
  modules: FeatureModule<Row>[];
  registryModule: string;
  baseFields?: readonly string[];
  fieldOrder: readonly (keyof Row)[];
  propertyTable: PropertyTable<Row>;
  extractRows(ctx: ModuleContext, impls: Map<string, ModuleImpl<Row, State>>): Row[] | Promise<Row[]>;
}

export function createRowDomain<Row, State, K extends ExtractTarget>(
  config: RowDomainConfig<Row, State, K>,
): ExtractDomain<K> {
  const baseFields = config.baseFields ?? ["id", "name"];
  return {
    target: config.target,
    title: config.title,
    label: config.label,
    modules: config.modules as FeatureModule<any>[],
    registryModule: config.registryModule,
    baseFields,
    async extract({ ctx, impls, enabled }, namespacedIds) {
      const rows = await config.extractRows(ctx, pickImpls<Row, State>(impls, config.modules));
      return projectRows(
        rows,
        config.modules,
        enabled,
        baseFields,
        config.fieldOrder,
        config.propertyTable,
        namespacedIds,
      ) as unknown as ExtractTargetMap[K];
    },
  };
}

export function resolveExtractTargets<T extends readonly ExtractTarget[]>(targets: T): ExtractTarget[] {
  if (!Array.isArray(targets) || targets.length === 0) {
    throw new Error(`At least one extract target is required. Known targets: ${EXTRACT_TARGETS.join(", ")}`);
  }
  const resolved: ExtractTarget[] = [];
  const seen = new Set<string>();
  for (const target of targets) {
    if (!(EXTRACT_TARGETS as readonly string[]).includes(target)) {
      throw new Error(`Unknown extract target '${String(target)}'. Known targets: ${EXTRACT_TARGETS.join(", ")}`);
    }
    if (seen.has(target)) continue;
    seen.add(target);
    resolved.push(target);
  }
  return resolved;
}

export async function runExtract<const T extends readonly ExtractTarget[]>(
  domains: readonly ExtractDomain[],
  targets: T,
  options: ExtractOptions,
): Promise<ExtractManyResult<T>> {
  configureLogFromOptions(options);
  const resolvedTargets = resolveExtractTargets(targets);
  const domainByTarget = new Map(domains.map(domain => [domain.target, domain]));
  const selectedDomains = resolvedTargets.map(target => {
    const domain = domainByTarget.get(target);
    if (!domain) throw new Error(`No extractor is registered for target '${target}'`);
    return domain;
  });

  const data: Record<string, unknown> = {};
  for (const target of resolvedTargets) data[target] = target === "mapColors" ? {} : [];

  if (options.listFeatures) {
    const modules = uniqueModules(selectedDomains.flatMap(domain => domain.modules));
    return {
      ...featureList(modules),
      data: data as ExtractSelectedData<T>,
    } as ExtractManyResult<T>;
  }

  const allModules = uniqueModules(selectedDomains.flatMap(domain => domain.modules));
  const selection: FeatureSelection = { only: options.only, enable: options.enable, disable: options.disable };
  const scoped = new Map<ExtractTarget, FeatureSelection | null>();
  for (const domain of selectedDomains) {
    scoped.set(domain.target, scopeSelection(domain.modules, selection, allModules));
  }

  const pipelineModules = uniqueModules(
    selectedDomains.filter(domain => scoped.get(domain.target) !== null).flatMap(domain => domain.modules),
  );
  const title = selectedDomains.length === 1 ? (selectedDomains[0]?.title ?? "Minecraft Data") : "Minecraft Data";
  const setup = await preparePipeline<unknown, unknown>({
    title,
    modules: pipelineModules as FeatureModule<unknown>[],
    selection: mergeSelection(...selectedDomains.map(domain => scoped.get(domain.target) ?? null)),
    version: options.version,
    cacheDir: options.cacheDir,
    lang: options.lang,
    baseFields: [...new Set(selectedDomains.flatMap(domain => domain.baseFields))],
  });

  const available = new Map<ExtractTarget, boolean>();
  let hasExtraction = false;
  for (const domain of selectedDomains) {
    const domainSelection = scoped.get(domain.target);
    const required = domain.registryModule ?? domain.requiredModule;
    const enabled = domainSelection !== null && (required === undefined || setup.enabled.has(required));
    available.set(domain.target, enabled);
    if (domainSelection !== null && !enabled && domain.registryModule) {
      printWarning(`registry '${domain.registryModule}' is unavailable; no ${domain.label} extracted`);
    }
    if (enabled) hasExtraction = true;
  }

  try {
    if (hasExtraction) printSection("Extraction");
    for (const domain of selectedDomains) {
      if (!available.get(domain.target)) continue;
      data[domain.target] = await domain.extract(
        {
          ctx: setup.ctx,
          impls: setup.impls,
          enabled: setup.enabled,
          moduleData: setup.moduleData,
        },
        options.namespacedIds ?? false,
      );
    }
  } finally {
    setup.zip.close?.();
    clearParseCache();
  }

  return {
    version: setup.version,
    data: data as ExtractSelectedData<T>,
    features: [...setup.enabled],
    skipped: Object.fromEntries(setup.skipped),
  };
}

function pickImpls<Row, State>(
  impls: Map<string, ModuleImpl<unknown, unknown>>,
  modules: FeatureModule<Row>[],
): Map<string, ModuleImpl<Row, State>> {
  const ids = new Set(modules.map(module => module.id));
  return new Map([...impls].filter(([id]) => ids.has(id))) as unknown as Map<string, ModuleImpl<Row, State>>;
}

export function writeExtractOutput(options: ExtractOptions, data: unknown, version: string): void {
  if (!options.outputPath) return;
  const file = writeOutput(options.outputPath, data, version);
  printSection("Output");
  printStep("file", file);
}

function uniqueModules(modules: FeatureModule<any>[]): FeatureModule<any>[] {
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

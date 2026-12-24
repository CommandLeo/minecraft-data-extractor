import type { ClassHierarchy } from "#core/classfile";
import { printWarning } from "#core/log";
import type { ProgressReporter } from "#core/progress";
import type { Jar } from "#core/zip";

interface ClassResolverContext {
  zip: Jar;
  dataVersion: number;
}

export interface ClassRef {
  /** Stable key used by module code to look the decompiled source up. */
  key: string;
  /** Internal names, first one present in the JAR wins. */
  names: string[];
  optional?: boolean;
  /** Inclusive world_version bounds for when this class exists. */
  minDataVersion?: number;
  maxDataVersion?: number;
}

export interface ModuleContext {
  version: string;
  dataVersion: number;
  /** Undefined when the run is memory-only. */
  cacheDir?: string;
  zip: Jar;
  lang: Record<string, string>;
  classHierarchy: ClassHierarchy;
  source(key: string): string | undefined;
  data<T>(moduleId: string): T;
  progress(total: number, unit: string): ProgressReporter;
}

export interface ModuleImpl<Row, State = unknown> {
  data?: unknown;
  apply?(row: Row, ctx: ModuleContext, state: State): void;
}

export interface FeatureModule<Row> {
  id: string;
  group: "block" | "item" | "entity" | "effect" | "potion" | "shared";
  /** Output fields this module writes; metadata lives in the domain property table. */
  properties: readonly (keyof Row)[];
  /** Always selected when its group runs, even with --only. */
  implicit?: boolean;
  requires?: readonly string[];
  classes?: readonly ClassRef[] | ((context: ClassResolverContext) => readonly ClassRef[]);
  create(ctx: ModuleContext): ModuleImpl<Row>;
}

export class UnsupportedFeature extends Error {}

export interface FeatureSelection {
  only?: string;
  enable?: string;
  disable?: string;
}

function splitIds(value: string | undefined): string[] {
  return (value ?? "")
    .split(",")
    .map(id => id.trim())
    .filter(Boolean);
}

function expandPatterns(all: FeatureModule<unknown>[], patterns: string[]): Set<string> {
  const ids = new Set<string>();
  for (const pattern of patterns) {
    let any = false;
    for (const module of all) {
      if (
        (pattern.endsWith("*") ? module.id.startsWith(pattern.slice(0, -"*".length)) : module.id === pattern) ||
        (pattern === "all" && !module.implicit)
      ) {
        ids.add(module.id);
        any = true;
      }
    }
    if (!any && pattern !== "all") {
      throw new Error(
        `Unknown feature '${pattern}'. Known features: ${all
          .map(m => m.id)
          .toSorted()
          .join(", ")}`,
      );
    }
  }
  return ids;
}

/**
 * Resolves a selection against every module, then keeps only ids that belong to `modules`.
 * Returns null when `only` names no feature in this module set, so a combined run can skip it.
 */
export function scopeSelection<Row>(
  modules: FeatureModule<Row>[],
  selection: FeatureSelection,
  allModules: FeatureModule<unknown>[],
): FeatureSelection | null {
  const known = new Set(modules.map(module => module.id));
  const onlyPatterns = splitIds(selection.only);
  const only = onlyPatterns.length > 0 ? expandPatterns(allModules, onlyPatterns) : undefined;
  const onlyHere = only ? [...only].filter(id => known.has(id)) : undefined;
  if (onlyHere && onlyHere.length === 0) return null;

  const enabled = [...expandPatterns(allModules, splitIds(selection.enable))].filter(id => known.has(id));
  const disabled = [...expandPatterns(allModules, splitIds(selection.disable))].filter(id => known.has(id));

  return {
    only: onlyHere?.join(","),
    enable: enabled.length > 0 ? enabled.join(",") : undefined,
    disable: disabled.length > 0 ? disabled.join(",") : undefined,
  };
}

export function selectModules<Row>(all: FeatureModule<Row>[], selection: FeatureSelection): FeatureModule<Row>[] {
  const allUnknown = all as unknown as FeatureModule<unknown>[];
  const only = splitIds(selection.only);
  const enabled = expandPatterns(allUnknown, splitIds(selection.enable));
  const disabled = expandPatterns(allUnknown, splitIds(selection.disable));
  const selected = new Set<string>();

  if (only.length > 0) {
    for (const id of expandPatterns(allUnknown, only)) selected.add(id);
  } else {
    // Default: every feature is enabled.
    for (const module of all) selected.add(module.id);
  }
  for (const id of enabled) selected.add(id);
  for (const module of all) if (module.implicit) selected.add(module.id);
  for (const id of disabled) selected.delete(id);

  // Features disabled directly, plus every feature that transitively requires one.
  const unavailable = new Set(disabled);
  for (let closing = true; closing;) {
    closing = false;
    for (const module of all) {
      if (unavailable.has(module.id)) continue;
      if ((module.requires ?? []).some(required => unavailable.has(required))) {
        unavailable.add(module.id);
        closing = true;
      }
    }
  }

  const byId = new Map(all.map(module => [module.id, module]));
  let changed = true;
  while (changed) {
    changed = false;
    for (const id of selected) {
      const module = byId.get(id);
      if (!module) continue;
      const missing = (module.requires ?? []).filter(required => !selected.has(required));
      if (missing.length === 0) continue;
      // An explicitly disabled dependency must drop the dependent, even under --only.
      const blockedByDisable = missing.some(required => unavailable.has(required));
      if (only.length > 0 && !unavailable.has(id) && !blockedByDisable) {
        for (const required of missing) {
          if (byId.has(required) && !selected.has(required)) {
            selected.add(required);
            changed = true;
          }
        }
      } else {
        printWarning(`disabling ${id}: requires disabled ${missing.join(", ")}`);
        selected.delete(id);
        changed = true;
      }
    }
  }

  return topologicalOrder(all.filter(module => selected.has(module.id)));
}

function topologicalOrder<Row>(modules: FeatureModule<Row>[]): FeatureModule<Row>[] {
  const byId = new Map(modules.map(module => [module.id, module]));
  const result: FeatureModule<Row>[] = [];
  const visiting = new Set<string>();
  const done = new Set<string>();

  const visit = (module: FeatureModule<Row>) => {
    if (done.has(module.id)) return;
    if (visiting.has(module.id)) throw new Error(`Circular feature dependency at '${module.id}'`);
    visiting.add(module.id);
    for (const required of module.requires ?? []) {
      const dependency = byId.get(required);
      if (dependency) visit(dependency);
    }
    visiting.delete(module.id);
    done.add(module.id);
    result.push(module);
  };

  for (const module of modules) visit(module);
  return result;
}

export function resolveClasses(
  zip: Jar,
  modules: FeatureModule<unknown>[],
  dataVersion: number,
): { names: Map<string, string>; missing: Map<string, string[]> } {
  const names = new Map<string, string>();
  const missing = new Map<string, string[]>();
  for (const module of modules) {
    const absent: string[] = [];
    const refs = typeof module.classes === "function" ? module.classes({ zip, dataVersion }) : (module.classes ?? []);
    for (const ref of refs) {
      if (ref.minDataVersion !== undefined && dataVersion < ref.minDataVersion) continue;
      if (ref.maxDataVersion !== undefined && dataVersion > ref.maxDataVersion) continue;
      if (names.has(ref.key)) continue;
      const found = ref.names.find(name => zip.getEntry(`${name}.class`));
      if (found) names.set(ref.key, found);
      else if (!ref.optional) absent.push(ref.names[0] ?? ref.key);
    }
    if (absent.length > 0) missing.set(module.id, absent);
  }
  return { names, missing };
}

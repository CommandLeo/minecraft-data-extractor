import { STATE_VALUE_ORDER } from "./directions.ts";

type ConditionMap<T> = T | { [condition: string]: ConditionMap<T> };

export interface ConditionalEntry<T> {
  values: ReadonlyMap<string, string>;
  value: T;
}

interface ConditionalOptions<T> {
  /** Ordering of condition names before nesting; lower comes first. */
  order?: (name: string) => number;
  /** Combine values for states that share the same conditions. */
  merge?: (values: T[]) => T;
  equals?: (a: T, b: T) => boolean;
}

const defaultEquals = (a: unknown, b: unknown): boolean => {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((value, index) => defaultEquals(value, b[index]));
  }
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
  return JSON.stringify(a) === JSON.stringify(b);
};

/**
 * Builds the smallest nested `name=value` condition map that maps every entry's
 * state to its value. Properties that never change the value are dropped.
 */
export function buildConditionalMap<T>(
  entries: readonly ConditionalEntry<T>[],
  options: ConditionalOptions<T> = {},
): ConditionMap<T> {
  if (entries.length === 0) throw new Error("buildConditionalMap needs at least one entry");
  const equals = options.equals ?? defaultEquals;
  if (entries.length === 1) return entries[0]!.value;
  if (!options.merge && isUniform(entries, equals)) return entries[0]!.value;

  // States that canonicalize to the same conditions share one value.
  const names = [...new Set(entries.flatMap(entry => [...entry.values.keys()]))];
  const keyOrder = [...names].toSorted();
  const grouped = new Map<string, ConditionalEntry<T>>();
  for (const entry of entries) {
    const key = mapKey(entry.values, keyOrder);
    const group = grouped.get(key);
    if (!group) {
      grouped.set(key, entry);
    } else if (options.merge) {
      group.value = options.merge([group.value, entry.value]);
    }
  }
  const rows = [...grouped.values()];
  if (isUniform(rows, equals)) return rows[0]!.value;

  const kept = new Set(names);
  for (const name of names) {
    const candidate = new Set(kept);
    candidate.delete(name);
    if (isConsistent(candidate, rows, equals)) kept.delete(name);
  }

  const ordered = [...kept];
  return nest(ordered, rows, equals, options.order, new Map());
}

function isConsistent<T>(names: Set<string>, entries: ConditionalEntry<T>[], equals: (a: T, b: T) => boolean): boolean {
  const order = [...names].toSorted();
  const seen = new Map<string, T>();
  for (const entry of entries) {
    const key = mapKey(entry.values, order);
    const previous = seen.get(key);
    if (previous !== undefined && !equals(previous, entry.value)) return false;
    seen.set(key, entry.value);
  }
  return true;
}

function nest<T>(
  names: string[],
  entries: ConditionalEntry<T>[],
  equals: (a: T, b: T) => boolean,
  order: ((name: string) => number) | undefined,
  costCache: Map<string, number>,
): ConditionMap<T> {
  if (isUniform(entries, equals)) return entries[0]!.value;

  const choice = chooseProperty(names, entries, equals, order, costCache);
  if (!choice) return entries[0]!.value;

  const rest = names.filter(name => name !== choice.name);
  const result: Record<string, ConditionMap<T>> = {};
  for (const [value, group] of orderedGroups(choice.name, choice.groups)) {
    result[`${choice.name}=${value}`] = nest(rest, group, equals, order, costCache);
  }
  return result;
}

/** Lifts the listed values to the front in order; the rest keep their source order. */
function orderedGroups<T>(
  name: string,
  groups: Map<string, ConditionalEntry<T>[]>,
): Iterable<[string, ConditionalEntry<T>[]]> {
  const order = STATE_VALUE_ORDER[name];
  if (!order) return groups;

  const remaining = new Map(groups);
  const result: Array<[string, ConditionalEntry<T>[]]> = [];
  for (const value of order) {
    const group = remaining.get(value);
    if (!group) continue;
    result.push([value, group]);
    remaining.delete(value);
  }
  result.push(...remaining);
  return result;
}

/**
 * Picks the property that produces the fewest condition keys. Ties keep the
 * caller's order, so maps only reorder when the tree actually gets smaller.
 */
function chooseProperty<T>(
  names: string[],
  entries: ConditionalEntry<T>[],
  equals: (a: T, b: T) => boolean,
  order: ((name: string) => number) | undefined,
  costCache: Map<string, number>,
): { name: string; groups: Map<string, ConditionalEntry<T>[]> } | null {
  let best: { name: string; groups: Map<string, ConditionalEntry<T>[]>; cost: number; position: number } | null = null;
  for (const name of candidates(names, order)) {
    const { groups, cost } = propertyCost(name, names, entries, equals, order, costCache);
    const position = positional(name, order);
    if (
      !best ||
      cost < best.cost ||
      (cost === best.cost && position < best.position) ||
      (cost === best.cost && position === best.position && name.localeCompare(best.name) < 0)
    ) {
      best = { name, groups, cost, position };
    }
  }
  return best ? { name: best.name, groups: best.groups } : null;
}

/** Minimum number of condition keys needed to resolve these entries. */
function minimalCost<T>(
  names: string[],
  entries: ConditionalEntry<T>[],
  equals: (a: T, b: T) => boolean,
  order: ((name: string) => number) | undefined,
  costCache: Map<string, number>,
): number {
  if (isUniform(entries, equals) || names.length === 0) return 0;
  const key = costKey(names, entries);
  const cached = costCache.get(key);
  if (cached !== undefined) return cached;

  let best = Number.POSITIVE_INFINITY;
  for (const name of candidates(names, order)) {
    const { cost } = propertyCost(name, names, entries, equals, order, costCache);
    if (cost < best) best = cost;
  }
  costCache.set(key, best);
  return best;
}

function propertyCost<T>(
  name: string,
  names: string[],
  entries: ConditionalEntry<T>[],
  equals: (a: T, b: T) => boolean,
  order: ((name: string) => number) | undefined,
  costCache: Map<string, number>,
): { groups: Map<string, ConditionalEntry<T>[]>; cost: number } {
  const groups = groupEntries(entries, name);
  const rest = names.filter(item => item !== name);
  let cost = groups.size;
  for (const group of groups.values()) {
    if (!isUniform(group, equals)) cost += minimalCost(rest, group, equals, order, costCache);
  }
  return { groups, cost };
}

function candidates(names: string[], order: ((name: string) => number) | undefined): string[] {
  const priority = names.filter(name => positional(name, order) < 0);
  return priority.length > 0 ? priority : names;
}

function isUniform<T>(entries: readonly ConditionalEntry<T>[], equals: (a: T, b: T) => boolean): boolean {
  const first = entries[0]!.value;
  return entries.every(entry => equals(entry.value, first));
}

function costKey<T>(names: string[], entries: ConditionalEntry<T>[]): string {
  const order = [...names].toSorted();
  const rows = entries.map(entry => `${mapKey(entry.values, order)}=${JSON.stringify(entry.value)}`).toSorted();
  return `${order.join(",")}|${rows.join(";")}`;
}

function positional(name: string, order: ((name: string) => number) | undefined): number {
  return order?.(name) ?? 0;
}

function groupEntries<T>(entries: ConditionalEntry<T>[], name: string): Map<string, ConditionalEntry<T>[]> {
  const groups = new Map<string, ConditionalEntry<T>[]>();
  for (const entry of entries) {
    const value = entry.values.get(name) ?? "";
    const group = groups.get(value) ?? [];
    group.push(entry);
    groups.set(value, group);
  }
  return groups;
}

function mapKey(values: ReadonlyMap<string, string>, names: string[]): string {
  let key = "";
  for (let index = 0; index < names.length; index++) {
    const name = names[index]!;
    key += `${name}=${values.get(name) ?? ""};`;
  }
  return key;
}

/**
 * Relabels equivalent condition values (for example `axis=x` and `axis=z` as
 * `axis=horizontal`) when their subtrees are identical.
 */
export function collapseEquivalentValues<T>(
  value: ConditionMap<T>,
  canonical: (name: string, propertyValue: string) => string,
): ConditionMap<T> {
  if (!isConditionMap(value)) return value;

  const collapsed: Record<string, ConditionMap<T>> = {};
  for (const [key, child] of Object.entries(value)) {
    collapsed[key] = collapseEquivalentValues(child, canonical);
  }

  const groups = new Map<string, string[]>();
  for (const key of Object.keys(collapsed)) {
    const separator = key.indexOf("=");
    if (separator < 0) continue;
    const name = key.slice(0, separator);
    const propertyValue = key.slice(separator + 1);
    const groupKey = `${name}=${canonical(name, propertyValue)}`;
    const group = groups.get(groupKey) ?? [];
    group.push(key);
    groups.set(groupKey, group);
  }

  for (const [canonicalKey, keys] of groups) {
    if (keys.length === 1) {
      const key = keys[0]!;
      if (key === canonicalKey) continue;
      collapsed[canonicalKey] = collapsed[key]!;
      delete collapsed[key];
      continue;
    }
    const first = collapsed[keys[0]!];
    if (!keys.every(key => defaultEquals(collapsed[key], first))) continue;
    for (const key of keys) delete collapsed[key];
    collapsed[canonicalKey] = first!;
  }

  // Collapsing can leave every remaining state with the same value; drop the map then.
  const remaining = Object.values(collapsed);
  if (remaining.length > 1 && remaining.every(child => defaultEquals(child, remaining[0]))) {
    return remaining[0]!;
  }
  return collapsed;
}

function isConditionMap<T>(value: ConditionMap<T>): value is Record<string, ConditionMap<T>> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Maps every leaf of a condition map and drops keys that become uniform. */
export function mapConditional<T, U = T>(value: ConditionMap<T>, fn: (value: T) => U): ConditionMap<U> {
  if (!isConditionMap(value)) return fn(value);
  const mapped: Record<string, ConditionMap<U>> = {};
  for (const [key, child] of Object.entries(value)) mapped[key] = mapConditional(child, fn);
  const remaining = Object.values(mapped);
  return remaining.length > 1 && remaining.every(child => defaultEquals(child, remaining[0])) ? remaining[0]! : mapped;
}

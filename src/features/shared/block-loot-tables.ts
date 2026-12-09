import type { FeatureModule } from "#core/pipeline/module";
import type { Jar } from "#core/zip";

export interface BlockLootTableData {
  /** Full block id -> full item id -> whether every drop of that item needs silk touch. */
  drops: ReadonlyMap<string, ReadonlyMap<string, boolean>>;
}

const DIRECTORIES = ["data/minecraft/loot_table/blocks/", "data/minecraft/loot_tables/blocks/"];

export const blockLootTablesModule: FeatureModule<unknown> = {
  id: "shared.block-loot-tables",
  group: "shared",
  properties: [],
  create(ctx) {
    return { data: { drops: readLootTables(ctx.zip) } satisfies BlockLootTableData };
  },
};

function readLootTables(zip: Jar): Map<string, Map<string, boolean>> {
  const result = new Map<string, Map<string, boolean>>();
  for (const entry of zip.getEntries()) {
    const directory = DIRECTORIES.find(dir => entry.entryName.startsWith(dir));
    if (!directory || !entry.entryName.endsWith(".json")) continue;
    const blockId = entry.entryName.slice(directory.length).replace(/\.json$/, "");
    try {
      const table = JSON.parse(entry.getData().toString("utf-8")) as unknown;
      result.set(`minecraft:${blockId}`, lootTableDrops(table));
    } catch {
      // Skip malformed loot tables.
    }
  }
  return result;
}

type JsonObject = Record<string, unknown>;

function isObject(value: unknown): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Maps every item the table can produce to whether all of its entries are gated by
 * a silk touch condition. An item with any ungated entry is false.
 */
// shortcut: conditions are opaque gates; nested loot_table entries and inverted silk conditions are not resolved.
export function lootTableDrops(table: unknown): Map<string, boolean> {
  const drops = new Map<string, boolean>();
  if (!isObject(table) || !Array.isArray(table.pools)) return drops;

  const visitEntry = (entry: unknown, silk: boolean): void => {
    if (!isObject(entry)) return;
    const gated = silk || hasSilkCondition(entry.conditions) || hasSilkCondition(entry.condition);
    if (entry.type === "minecraft:item" && typeof entry.name === "string") {
      drops.set(entry.name, (drops.get(entry.name) ?? true) && gated);
    }
    if (Array.isArray(entry.children)) {
      let childSilk = gated;
      for (const child of entry.children) {
        visitEntry(child, childSilk);
        if (isObject(child) && hasInvertedSilkCondition(child.conditions ?? child.condition)) childSilk = true;
      }
    }
  };

  for (const pool of table.pools) {
    if (!isObject(pool) || !Array.isArray(pool.entries)) continue;
    const gated = hasSilkCondition(pool.conditions) || hasSilkCondition(pool.condition);
    for (const entry of pool.entries) visitEntry(entry, gated);
  }
  return drops;
}

/** An alternative branch gated by NOT silk touch makes every later sibling reachable only with silk. */
function hasInvertedSilkCondition(condition: unknown): boolean {
  if (Array.isArray(condition)) return condition.some(hasInvertedSilkCondition);
  if (!isObject(condition)) return false;
  const type = condition.type ?? condition.condition;
  if (type === "minecraft:inverted") return hasSilkCondition(condition.term);
  if (type === "minecraft:all_of") {
    const terms = condition.terms ?? condition.conditions;
    return Array.isArray(terms) && terms.some(hasInvertedSilkCondition);
  }
  return false;
}

function hasSilkCondition(condition: unknown): boolean {
  if (typeof condition === "string") return condition === "minecraft:tool/can_silk_touch";
  if (Array.isArray(condition)) return condition.some(hasSilkCondition);
  if (!isObject(condition)) return false;
  if (condition.condition === "minecraft:tool/can_silk_touch" || condition.type === "minecraft:tool/can_silk_touch") {
    return true;
  }
  if (condition.condition === "minecraft:match_tool" || condition.type === "minecraft:match_tool") {
    return hasSilkTouchEnchantment(condition.predicate);
  }
  const type = condition.type ?? condition.condition;
  const terms = condition.terms ?? condition.conditions;
  if (type === "minecraft:all_of") {
    return Array.isArray(terms) && terms.some(hasSilkCondition);
  }
  if (type === "minecraft:any_of" || type === "minecraft:alternative") {
    return Array.isArray(terms) && terms.length > 0 && terms.every(hasSilkCondition);
  }
  return false;
}

function hasSilkTouchEnchantment(predicate: unknown): boolean {
  if (!isObject(predicate)) return false;
  const source = isObject(predicate.predicates) ? predicate.predicates : predicate;
  const enchantments = source["minecraft:enchantments"] ?? source.enchantments;
  if (!Array.isArray(enchantments)) return false;
  return enchantments.some(entry => {
    if (!isObject(entry)) return false;
    const id = entry.enchantments;
    return Array.isArray(id) ? id.includes("minecraft:silk_touch") : id === "minecraft:silk_touch";
  });
}

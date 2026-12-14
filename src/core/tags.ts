import type { Jar } from "#core/zip";

export const ITEM_TAG_DIRECTORIES = ["data/minecraft/tags/item/", "data/minecraft/tags/items/"];
export const BLOCK_TAG_DIRECTORIES = ["data/minecraft/tags/block/", "data/minecraft/tags/blocks/"];

export function normalizeId(id: string): string {
  return id.startsWith("minecraft:") ? id : `minecraft:${id}`;
}

/** Removes the default namespace from a bare id, `#tag` reference or predicate value. */
export function stripMinecraftNamespace(value: string): string {
  return value.replace(/(^|[=#])minecraft:/g, "$1");
}

/** Recursively strips the default namespace from every string in an id-bearing value. */
export function stripMinecraftNamespaces(value: unknown): unknown {
  if (typeof value === "string") return stripMinecraftNamespace(value);
  if (Array.isArray(value)) return value.map(stripMinecraftNamespaces);
  if (typeof value === "object" && value !== null) {
    return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, stripMinecraftNamespaces(entry)]));
  }
  return value;
}

function normalizeTagId(id: string): string {
  const trimmed = id.startsWith("#") ? id.slice(1) : id;
  return trimmed.startsWith("minecraft:") ? trimmed : `minecraft:${trimmed}`;
}

const rawTagCache = new WeakMap<Jar, Map<string, Map<string, string[]>>>();

/** Loads raw tag -> values maps from any of the given directories inside the JAR. */
export function loadRawTags(zip: Jar, directories: string[]): Map<string, string[]> {
  let byDirectories = rawTagCache.get(zip);
  if (!byDirectories) {
    byDirectories = new Map();
    rawTagCache.set(zip, byDirectories);
  }
  const key = directories.join("\n");
  const cached = byDirectories.get(key);
  if (cached) return cached;

  const rawTags = new Map<string, string[]>();
  for (const entry of zip.getEntries()) {
    const directory = directories.find(dir => entry.entryName.startsWith(dir));
    if (!directory || !entry.entryName.endsWith(".json")) continue;
    const tagName = entry.entryName.slice(directory.length).replace(/\.json$/, "");
    try {
      const data = JSON.parse(entry.getData().toString("utf-8")) as {
        values?: (string | { id?: string })[];
      };
      const values = (data.values || [])
        .map(v => (typeof v === "string" ? v : v?.id))
        .filter((v): v is string => typeof v === "string");
      rawTags.set(normalizeTagId(tagName), values);
    } catch {
      // Skip malformed tags
    }
  }
  byDirectories.set(key, rawTags);
  return rawTags;
}

/** Expands nested #tag references into concrete entry ids. */
export function resolveTag(rawTags: Map<string, string[]>, tagId: string, visited = new Set<string>()): string[] {
  const normalized = normalizeTagId(tagId);
  if (visited.has(normalized)) return [];
  visited.add(normalized);

  const entries = new Set<string>();
  for (const value of rawTags.get(normalized) || []) {
    if (value.startsWith("#")) {
      for (const entry of resolveTag(rawTags, value, visited)) entries.add(entry);
    } else {
      entries.add(normalizeId(value));
    }
  }
  return Array.from(entries);
}

/** Maps each entry id to the tags that contain it. */
export function invertTags(rawTags: Map<string, string[]>): Map<string, string[]> {
  const result = new Map<string, string[]>();
  for (const [tagId] of rawTags) {
    for (const entryId of resolveTag(rawTags, tagId)) {
      let tags = result.get(entryId);
      if (!tags) {
        tags = [];
        result.set(entryId, tags);
      }
      tags.push(tagId);
    }
  }
  for (const tags of result.values()) tags.sort();
  return result;
}

import { printWarning } from "#core/log";
import type { FeatureModule } from "#core/pipeline/module";
import { BLOCK_TAG_DIRECTORIES, loadRawTags, resolveTag } from "#core/tags";
import type { Jar } from "#core/zip";
import { GENERATION_MARKERS } from "#features/shared/structures";

export interface WorldgenData {
  /**
   * Every `minecraft:` id worldgen data names. Not all are blocks: noise and feature ids share the
   * shape. Only a real block row ever asks for one, so the registry decides what is a block.
   */
  blocks: ReadonlySet<string>;
}

/**
 * Terrain and feature configs. `feature`/`configured_feature` cover both naming eras; the
 * material, condition and provider registries split surface rules out in newer snapshots.
 * Placed features only name other features, so they are skipped.
 */
const DIRECTORIES = [
  "data/minecraft/worldgen/noise_settings/",
  "data/minecraft/worldgen/material_rule/",
  "data/minecraft/worldgen/material_condition/",
  "data/minecraft/worldgen/block_state_provider/",
  "data/minecraft/worldgen/feature/",
  "data/minecraft/worldgen/configured_feature/",
];

/**
 * Values of these keys are tag ids, registry type names or blocks a feature may replace,
 * which may collide with block ids but do not describe what the world places.
 */
const IGNORED_KEYS = new Set([
  "tag",
  "tags",
  "type",
  "blocks",
  "can_be_placed_on",
  "valid_blocks",
  "accepted_neighbors",
]);

const cache = new WeakMap<Jar, WorldgenData>();

export const worldgenModule: FeatureModule<unknown> = {
  id: "shared.worldgen",
  group: "shared",
  properties: [],
  create(ctx) {
    let data = cache.get(ctx.zip);
    if (!data) {
      data = readWorldgen(ctx.zip);
      cache.set(ctx.zip, data);
    }
    return { data };
  },
};

function readWorldgen(zip: Jar): WorldgenData {
  const blocks = new Set<string>();
  let failed = 0;
  let tags: Map<string, string[]> | undefined;
  // Only the tags a `random_block` provider places are expanded; reading them early costs a pass
  // over every block tag for JARs that place none.
  const expandTag = (tag: string): string[] => {
    tags ??= loadRawTags(zip, BLOCK_TAG_DIRECTORIES);
    return resolveTag(tags, tag.slice(1));
  };
  for (const entry of zip.getEntries()) {
    if (!DIRECTORIES.some(dir => entry.entryName.startsWith(dir)) || !entry.entryName.endsWith(".json")) continue;
    try {
      collectBlockIds(JSON.parse(entry.getData().toString("utf-8")), "", blocks, expandTag);
    } catch {
      failed++;
    }
  }
  if (failed > 0) printWarning(`skipped ${failed} unreadable worldgen ${failed === 1 ? "file" : "files"}`);
  return { blocks };
}

/**
 * Block ids appear under many keys and shapes (`result_state`, `state`, `data`, `id`, `filler_block`…),
 * so any `minecraft:` string counts. Tags and feature ids never match a block row, except a
 * `random_block` provider, whose `blocks` field names what the feature places.
 */
function collectBlockIds(node: unknown, key: string, blocks: Set<string>, expandTag: (tag: string) => string[]): void {
  if (Array.isArray(node)) {
    for (const value of node) collectBlockIds(value, key, blocks, expandTag);
    return;
  }
  if (typeof node === "string") {
    if (!IGNORED_KEYS.has(key) && !node.startsWith("#")) addBlockId(node, blocks);
    return;
  }
  if (typeof node !== "object" || node === null) return;
  if ((node as { type?: unknown }).type === "minecraft:random_block") {
    const placed = (node as { blocks?: unknown }).blocks;
    if (typeof placed === "string") {
      for (const id of placed.startsWith("#") ? expandTag(placed) : [placed]) addBlockId(id, blocks);
    } else if (Array.isArray(placed)) {
      for (const id of placed) if (typeof id === "string") addBlockId(id, blocks);
    }
  }
  for (const [name, value] of Object.entries(node)) collectBlockIds(value, name, blocks, expandTag);
}

function addBlockId(id: string, blocks: Set<string>): void {
  if (!id.startsWith("minecraft:") || GENERATION_MARKERS.has(id)) return;
  blocks.add(id);
}

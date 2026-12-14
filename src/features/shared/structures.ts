import { printWarning } from "#core/log";
import type { FeatureModule } from "#core/pipeline/module";
import type { Jar } from "#core/zip";
import { collectTemplateBlocks } from "#features/shared/nbt";

export interface StructureData {
  /** Full block id -> whether any structure template or processor places it. */
  blocks: ReadonlySet<string>;
}

const STRUCTURE_DIRECTORIES = ["data/minecraft/structure/", "data/minecraft/structures/"];
const PROCESSOR_DIRECTORY = "data/minecraft/worldgen/processor_list/";

/** Blocks that appear in generation data as scaffolding or absence of content, never as placed blocks. */
export const GENERATION_MARKERS = new Set([
  "minecraft:air",
  "minecraft:cave_air",
  "minecraft:void_air",
  "minecraft:jigsaw",
  "minecraft:structure_block",
  "minecraft:structure_void",
]);

const cache = new WeakMap<Jar, StructureData>();

export const structuresModule: FeatureModule<unknown> = {
  id: "shared.structures",
  group: "shared",
  properties: [],
  create(ctx) {
    let data = cache.get(ctx.zip);
    if (!data) {
      data = readStructures(ctx.zip);
      cache.set(ctx.zip, data);
    }
    return { data };
  },
};

function readStructures(zip: Jar): StructureData {
  const blocks = new Set<string>();
  let failed = 0;
  for (const entry of zip.getEntries()) {
    if (STRUCTURE_DIRECTORIES.some(dir => entry.entryName.startsWith(dir)) && entry.entryName.endsWith(".nbt")) {
      try {
        collectTemplateBlocks(entry.getData(), id => addBlock(blocks, id));
      } catch {
        failed++;
      }
      continue;
    }
    if (entry.entryName.startsWith(PROCESSOR_DIRECTORY) && entry.entryName.endsWith(".json")) {
      try {
        addProcessorBlocks(JSON.parse(entry.getData().toString("utf-8")), blocks);
      } catch {
        failed++;
      }
    }
  }
  if (failed > 0) printWarning(`skipped ${failed} unreadable structure ${failed === 1 ? "entry" : "entries"}`);
  return { blocks };
}

/** Rule processors replace template blocks with `output_state`; `block_age` has no JSON counterpart. */
function addProcessorBlocks(node: unknown, blocks: Set<string>): void {
  if (Array.isArray(node)) {
    for (const value of node) addProcessorBlocks(value, blocks);
    return;
  }
  if (!isObject(node)) return;
  addBlockState(node.output_state, blocks);
  for (const value of Object.values(node)) addProcessorBlocks(value, blocks);
}

/** A processor output is a block state string, or a block state object in older data. */
function addBlockState(value: unknown, blocks: Set<string>): void {
  if (typeof value === "string") {
    addBlock(blocks, value.split("[")[0] as string);
    return;
  }
  if (!isObject(value)) return;
  const id = typeof value.Name === "string" ? value.Name : typeof value.id === "string" ? value.id : null;
  if (id) addBlock(blocks, id);
}

function addBlock(blocks: Set<string>, id: string): void {
  if (!GENERATION_MARKERS.has(id)) blocks.add(id);
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

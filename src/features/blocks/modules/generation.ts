import { readJavaClassHeader } from "#core/classfile";
import { printWarning } from "#core/log";
import type { FeatureModule } from "#core/pipeline/module";
import { BLOCK_TAG_DIRECTORIES, loadRawTags, resolveTag } from "#core/tags";
import type { Jar } from "#core/zip";
import type { BlockRegistryData } from "#features/blocks/modules/registry";
import type { BlockIdConstants } from "#features/blocks/parsers/block-id-constants";
import type { BlockModuleImpl } from "#features/blocks/types";
import type { StructureData } from "#features/shared/structures";
import { GENERATION_MARKERS } from "#features/shared/structures";
import type { TagIdData } from "#features/shared/tag-ids";
import type { WorldgenData } from "#features/shared/worldgen";
import type { BlockData } from "#types/block";

const LEVELGEN_PREFIX = "net/minecraft/world/level/levelgen/";
const FEATURE = `${LEVELGEN_PREFIX}feature/Feature`;
const PROCESSOR = `${LEVELGEN_PREFIX}structure/templatesystem/StructureProcessor`;
const DECORATOR = `${LEVELGEN_PREFIX}feature/treedecorators/TreeDecorator`;
const STRUCTURE_PIECE = `${LEVELGEN_PREFIX}structure/StructurePiece`;
const ANCHORS = new Set([FEATURE, PROCESSOR, DECORATOR, STRUCTURE_PIECE]);

/**
 * Blocks grown out of an already generated block: chorus growth, sculk spreading, resin clumps.
 * They are written by block classes and block entities, which no feature or processor names.
 */
const GROWN_BLOCKS = ["chorus_flower", "chorus_plant", "resin_clump", "sculk"] as const;

/**
 * Ids a generation class mentions without placing them in a generated world: the End portal and
 * gateway only appear after the dragon fight, and `stone_stairs` is only a replacement input of
 * `BlackstoneReplaceProcessor`. A template or worldgen file that really places one wins over the
 * list; a feature or piece class that places one is not detected and needs the entry removed by hand.
 */
const NOT_WORLDGEN_BLOCKS = ["end_gateway", "end_portal", "stone_stairs"] as const;

/**
 * Block ids of every feature, structure processor, tree decorator and structure piece, read from
 * the `Blocks` fields its class file references, plus the block tags a feature reads, because some
 * place from a tag rather than a constant. `*REPLACEABLE*` tags are inputs, not placements. Nested
 * classes count: monuments and strongholds keep their pieces in them. Nothing is decompiled, and a
 * class that places blocks through data providers names no block, so it has nothing to add.
 */
export function generationBlockIds(
  zip: Jar,
  constants: BlockIdConstants,
  tagIds: ReadonlyMap<string, string>,
): string[] {
  for (const anchor of ANCHORS) {
    if (!zip.getEntry(`${anchor}.class`))
      printWarning(`no ${anchor} in this version; its block placements are skipped`);
  }
  let tags: Map<string, string[]> | undefined;
  const expandTag = (tagId: string): string[] => {
    tags ??= loadRawTags(zip, BLOCK_TAG_DIRECTORIES);
    return resolveTag(tags, tagId);
  };
  const memo = new Map<string, string | null>();
  const anchorOf = (name: string): string | null => {
    if (ANCHORS.has(name)) return name;
    const cached = memo.get(name);
    if (cached !== undefined) return cached;
    memo.set(name, null); // cycles do not occur, this only stops runaway recursion
    const header = readJavaClassHeader(zip, name);
    const fromSuper = header?.superClass ? anchorOf(header.superClass) : null;
    const fromInterfaces = header?.interfaces.map(anchorOf).find(anchor => anchor !== null) ?? null;
    const anchor = fromSuper ?? fromInterfaces;
    memo.set(name, anchor);
    return anchor;
  };

  const ids = new Set<string>();
  const add = (id: string): void => {
    if (!GENERATION_MARKERS.has(id)) ids.add(id);
  };
  for (const entry of zip.getEntries()) {
    if (!entry.entryName.startsWith(LEVELGEN_PREFIX) || !entry.entryName.endsWith(".class")) continue;
    const name = entry.entryName.slice(0, -".class".length);
    if (ANCHORS.has(name)) continue;
    const header = readJavaClassHeader(zip, name);
    if (!header || (header.blockFieldRefs.length === 0 && header.blockTagRefs.length === 0)) continue;
    const anchor = anchorOf(name);
    if (anchor === null) continue;
    for (const field of header.blockFieldRefs) {
      const id = constants.itemIds.get(field) ?? constants.ids.get(field);
      if (id) add(`minecraft:${id}`);
    }
    if (anchor !== FEATURE) continue;
    for (const field of header.blockTagRefs) {
      const tagId = tagIds.get(field);
      if (!tagId || tagId.includes("replaceable")) continue;
      for (const id of expandTag(tagId)) add(id);
    }
  }
  return [...ids];
}

export const structureGenerationModule: FeatureModule<BlockData> = {
  id: "block.structure-generation",
  group: "block",
  properties: ["generatesInStructures"],
  requires: ["shared.structures"],
  create(ctx) {
    const blocks = ctx.data<StructureData>("shared.structures").blocks;
    const impl: BlockModuleImpl = {
      apply(row, _ctx, { candidate }) {
        row.generatesInStructures = blocks.has(`minecraft:${candidate.blockId}`);
      },
    };
    return impl;
  },
};

export const naturalGenerationModule: FeatureModule<BlockData> = {
  id: "block.worldgen",
  group: "block",
  properties: ["generatesNaturally"],
  requires: ["block.registry", "shared.structures", "shared.worldgen", "shared.tag-ids"],
  create(ctx) {
    const tagIds = ctx.data<TagIdData>("shared.tag-ids").ids.blocks;
    const structures = ctx.data<StructureData>("shared.structures").blocks;
    const worldgen = ctx.data<WorldgenData>("shared.worldgen").blocks;
    const generated = new Set<string>([
      ...structures,
      ...worldgen,
      ...generationBlockIds(ctx.zip, ctx.data<BlockRegistryData>("block.registry").blockIds, tagIds),
    ]);
    for (const id of GROWN_BLOCKS) generated.add(`minecraft:${id}`);
    // Data that really places one of these wins, so the subset invariant holds and a new placement
    // is never lost to the curated list.
    for (const id of NOT_WORLDGEN_BLOCKS) {
      const full = `minecraft:${id}`;
      if (!structures.has(full) && !worldgen.has(full)) generated.delete(full);
    }
    const impl: BlockModuleImpl = {
      apply(row, _ctx, { candidate }) {
        row.generatesNaturally = generated.has(`minecraft:${candidate.blockId}`);
      },
    };
    return impl;
  },
};

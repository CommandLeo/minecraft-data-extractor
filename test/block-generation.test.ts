import { describe, expect, test } from "bun:test";

import AdmZip from "adm-zip";

import type { ModuleContext } from "#core/pipeline/module";
import {
  generationBlockIds,
  naturalGenerationModule,
  structureGenerationModule,
} from "#features/blocks/modules/generation";
import type { BlockModuleImpl, BlockRowState } from "#features/blocks/types";
import { parseTagIds } from "#features/shared/tag-ids";
import type { BlockData } from "#types/block";

import { addClass } from "./class-file.ts";

const PREFIX = "net/minecraft/world/level/levelgen";
const FEATURE = `${PREFIX}/feature/Feature`;
const PROCESSOR = `${PREFIX}/structure/templatesystem/StructureProcessor`;
const DECORATOR = `${PREFIX}/feature/treedecorators/TreeDecorator`;
const PIECE = `${PREFIX}/structure/StructurePiece`;
const FEATURE_IMPL = `${PREFIX}/feature/PlacesSculk`;
const SECOND_FEATURE_IMPL = `${PREFIX}/feature/PlacesKelp`;
const FEATURE_CONFIG = `${PREFIX}/feature/PlacesSculk$Config`;
const PROCESSOR_IMPL = `${PREFIX}/structure/templatesystem/AgesBlocks`;
const DECORATOR_IMPL = `${PREFIX}/feature/treedecorators/GrowsMushrooms`;
const PIECE_IMPL = `${PREFIX}/structure/structures/SomePiece`;
const PIECE_ROOM = `${PREFIX}/structure/structures/SomePiece$Room`;
const TAG_FEATURE = `${PREFIX}/feature/PlacesCorals`;
const PICKAXE_FEATURE = `${PREFIX}/feature/MinesPickaxeBlocks`;
const WOOL_FEATURE = `${PREFIX}/feature/PlacesWool`;
const REPLACEABLE_FEATURE = `${PREFIX}/feature/ReplacesGrass`;
const CONFIG_ONLY = `${PREFIX}/feature/ReadsNoBlocks`;
const UNRELATED = `${PREFIX}/feature/NoiseRouter`;

const BLOCK_IDS = [
  "sculk",
  "moving_piston",
  "crying_obsidian",
  "shelf_mushroom",
  "chorus_flower",
  "chorus_plant",
  "resin_clump",
  "end_gateway",
  "end_portal",
  "stone_stairs",
  "diamond_block",
  "dark_prismarine",
  "wet_sponge",
  "kelp",
  "tube_coral",
  "brain_coral",
  "torchflower",
  "emerald_block",
  "white_wool",
];

const BLOCK_TAGS_SOURCE = `package net.minecraft.tags;
public class BlockTags {
  public static final TagKey<Block> CORALS = create("corals");
  public static final TagKey<Block> REPLACEABLE_BY_TREES = create("replaceable_by_trees");
  public static final TagKey<Block> MINEABLE_WITH_PICKAXE = create("mineable/pickaxe");
  public static final TagKey<Block> WOOL = BlockItemTags.WOOL.block();
}`;
const BLOCK_ITEM_TAGS_SOURCE = `package net.minecraft.tags;
public class BlockItemTags {
  public static final BlockItemTagId WOOL = BlockItemTagId.create("wool");
}`;
const TAG_IDS = parseTagIds(BLOCK_ITEM_TAGS_SOURCE, BLOCK_TAGS_SOURCE, undefined).blocks;

const CONSTANTS = {
  itemIds: new Map(BLOCK_IDS.map(id => [id.toUpperCase(), id])),
  ids: new Map<string, string>(),
};

function zip(): AdmZip {
  const archive = new AdmZip();
  addClass(archive, FEATURE, null);
  addClass(archive, PROCESSOR, null);
  addClass(archive, DECORATOR, "java/lang/Object");
  addClass(archive, PIECE, "java/lang/Object");
  addClass(archive, FEATURE_IMPL, "java/lang/Object", [], [FEATURE], ["SCULK"]);
  addClass(archive, SECOND_FEATURE_IMPL, "java/lang/Object", [], [FEATURE], ["KELP"]);
  // Inner classes are scanned too: monuments and strongholds keep their pieces in them.
  addClass(archive, FEATURE_CONFIG, "java/lang/Object", [], [], ["MOVING_PISTON"]);
  addClass(archive, PROCESSOR_IMPL, PROCESSOR, [], [], ["CRYING_OBSIDIAN"]);
  addClass(archive, DECORATOR_IMPL, DECORATOR, [], [], ["SHELF_MUSHROOM"]);
  addClass(archive, PIECE_IMPL, PIECE, [], [], ["DARK_PRISMARINE"]);
  addClass(archive, PIECE_ROOM, PIECE_IMPL, [], [], ["WET_SPONGE"]);
  // A feature that places from a tag names no block; `*REPLACEABLE*` tags are inputs and skipped.
  addClass(archive, TAG_FEATURE, "java/lang/Object", [], [FEATURE], [], ["CORALS"]);
  addClass(archive, PICKAXE_FEATURE, "java/lang/Object", [], [FEATURE], [], ["MINEABLE_WITH_PICKAXE"]);
  addClass(archive, WOOL_FEATURE, "java/lang/Object", [], [FEATURE], [], ["WOOL"]);
  addClass(archive, REPLACEABLE_FEATURE, "java/lang/Object", [], [FEATURE], [], ["REPLACEABLE_BY_TREES"]);
  archive.addFile(
    "data/minecraft/tags/block/corals.json",
    Buffer.from(JSON.stringify({ values: ["minecraft:tube_coral", "minecraft:brain_coral"] })),
  );
  archive.addFile(
    "data/minecraft/tags/block/replaceable_by_trees.json",
    Buffer.from(JSON.stringify({ values: ["minecraft:torchflower"] })),
  );
  // Tag ids can differ from the field name (`MINEABLE_WITH_PICKAXE` -> `mineable/pickaxe`).
  archive.addFile(
    "data/minecraft/tags/block/mineable/pickaxe.json",
    Buffer.from(JSON.stringify({ values: ["minecraft:emerald_block"] })),
  );
  archive.addFile(
    "data/minecraft/tags/block/wool.json",
    Buffer.from(JSON.stringify({ values: ["minecraft:white_wool"] })),
  );
  addClass(archive, CONFIG_ONLY, "java/lang/Object", [], [FEATURE]);
  addClass(archive, UNRELATED, "java/lang/Object", [], [], ["DIAMOND_BLOCK"]);
  return archive;
}

function context(): ModuleContext {
  const data = new Map<string, unknown>([
    ["shared.structures", { blocks: new Set(["minecraft:oak_planks", "minecraft:spawner"]) }],
    ["shared.worldgen", { blocks: new Set(["minecraft:stone"]) }],
    ["block.registry", { blockIds: CONSTANTS }],
    ["shared.tag-ids", { ids: { blocks: TAG_IDS, items: new Map<string, string>() } }],
  ]);
  return { zip: zip(), data: (id: string) => data.get(id) } as unknown as ModuleContext;
}

function generated(impl: BlockModuleImpl, id: string, ctx: ModuleContext, field: keyof BlockData): unknown {
  const row: BlockData = { id, name: id };
  impl.apply?.(row, ctx, { candidate: { blockId: id } } as unknown as BlockRowState);
  return row[field];
}

describe("generation block ids", () => {
  test("reads Blocks fields and feature tags of generation classes, and nothing else", () => {
    expect(generationBlockIds(zip(), CONSTANTS, TAG_IDS).toSorted()).toEqual([
      "minecraft:brain_coral",
      "minecraft:crying_obsidian",
      "minecraft:dark_prismarine",
      "minecraft:emerald_block",
      "minecraft:kelp",
      "minecraft:sculk",
      "minecraft:shelf_mushroom",
      "minecraft:tube_coral",
      "minecraft:wet_sponge",
      "minecraft:white_wool",
    ]);
  });
});

describe("block.structure-generation", () => {
  test("marks blocks used by templates and processors", () => {
    const ctx = context();
    const impl = structureGenerationModule.create(ctx) as BlockModuleImpl;

    expect(generated(impl, "oak_planks", ctx, "generatesInStructures")).toBe(true);
    expect(generated(impl, "spawner", ctx, "generatesInStructures")).toBe(true);
    expect(generated(impl, "stone", ctx, "generatesInStructures")).toBe(false);
  });
});

describe("block.worldgen", () => {
  test("unions worldgen, structures and the generation classes' blocks", () => {
    const ctx = context();
    const impl = naturalGenerationModule.create(ctx) as BlockModuleImpl;

    expect(generated(impl, "stone", ctx, "generatesNaturally")).toBe(true);
    expect(generated(impl, "oak_planks", ctx, "generatesNaturally")).toBe(true);
    expect(generated(impl, "sculk", ctx, "generatesNaturally")).toBe(true);
    expect(generated(impl, "crying_obsidian", ctx, "generatesNaturally")).toBe(true);
    expect(generated(impl, "shelf_mushroom", ctx, "generatesNaturally")).toBe(true);
    expect(generated(impl, "dark_prismarine", ctx, "generatesNaturally")).toBe(true);
    expect(generated(impl, "wet_sponge", ctx, "generatesNaturally")).toBe(true);
    expect(generated(impl, "tube_coral", ctx, "generatesNaturally")).toBe(true);
    expect(generated(impl, "emerald_block", ctx, "generatesNaturally")).toBe(true);
    expect(generated(impl, "white_wool", ctx, "generatesNaturally")).toBe(true);
    expect(generated(impl, "torchflower", ctx, "generatesNaturally")).toBe(false);
    expect(generated(impl, "moving_piston", ctx, "generatesNaturally")).toBe(false);
    expect(generated(impl, "diamond_block", ctx, "generatesNaturally")).toBe(false);
  });

  test("drops ids a feature only names and adds the grown ones", () => {
    const ctx = context();
    const impl = naturalGenerationModule.create(ctx) as BlockModuleImpl;

    expect(generated(impl, "end_portal", ctx, "generatesNaturally")).toBe(false);
    expect(generated(impl, "end_gateway", ctx, "generatesNaturally")).toBe(false);
    expect(generated(impl, "stone_stairs", ctx, "generatesNaturally")).toBe(false);
    expect(generated(impl, "chorus_plant", ctx, "generatesNaturally")).toBe(true);
    expect(generated(impl, "resin_clump", ctx, "generatesNaturally")).toBe(true);
  });

  test("keeps a dropped id that worldgen data really places", () => {
    const ctx = context();
    (ctx.data("shared.worldgen") as { blocks: Set<string> }).blocks.add("minecraft:stone_stairs");
    const impl = naturalGenerationModule.create(ctx) as BlockModuleImpl;

    expect(generated(impl, "stone_stairs", ctx, "generatesNaturally")).toBe(true);
  });

  test("keeps a dropped id that a structure template really places", () => {
    const ctx = context();
    (ctx.data("shared.structures") as { blocks: Set<string> }).blocks.add("minecraft:end_portal");
    const impl = naturalGenerationModule.create(ctx) as BlockModuleImpl;

    expect(generated(impl, "end_portal", ctx, "generatesNaturally")).toBe(true);
  });
});

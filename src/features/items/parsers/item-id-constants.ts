import type Parser from "tree-sitter";

import { findFieldAccess, getMethodArguments, getVariableDeclarator, parseJavaSource, typeBaseName } from "#core/java";
import {
  parseBlockItemIds,
  parseFieldIds,
  parseStringFactoryIds,
  type BlockItemIdMaps,
} from "#features/shared/id-constants";

const ITEM_TYPES = new Set(["Item", "ColorCollection", "WeatheringCopperCollection"]);
const BLOCK_TYPES = new Set(["Block", "ColorCollection", "WeatheringCopperCollection"]);
const ITEM_ID_CLASSES = ["BlockItemIds", "ItemIds", "BlockItemId"];

export interface ItemIdConstants {
  /** ItemIds constant name to item id. */
  items: Map<string, string>;
  /** BlockItemIds constant name to the block item's item id. */
  blockItems: Map<string, string>;
}

interface ItemIdSupport {
  entityIds: Map<string, string>;
  potteryIds: Map<string, string>;
  trimIds: Map<string, string>;
  songIds: Map<string, string>;
}

export function parseItemIdConstants(
  itemIdsSource: string | undefined,
  blockItemIdsSource: string | undefined,
  support: ItemIdSupport,
): ItemIdConstants {
  const items = parseStringFactoryIds(itemIdsSource);
  if (itemIdsSource) {
    const tree = parseJavaSource(itemIdsSource);
    const declarations = [
      ...tree.rootNode.descendantsOfType("field_declaration"),
      ...tree.rootNode.descendantsOfType("constant_declaration"),
    ];
    for (const field of declarations) {
      const declarator = getVariableDeclarator(field);
      if (!declarator || declarator.value.type !== "method_invocation") continue;
      const factory = declarator.value.childForFieldName("name")?.text;
      if (!factory || !CUSTOM_FACTORIES.has(factory)) continue;
      const access = findFieldAccess(getMethodArguments(declarator.value)[0], [
        "EntityTypeIds",
        "DecoratedPotPatterns",
        "TrimPatterns",
        "JukeboxSongs",
      ]);
      if (!access) throw new Error(`Unsupported ${factory} argument`);
      const map =
        access.object === "EntityTypeIds"
          ? support.entityIds
          : access.object === "DecoratedPotPatterns"
            ? support.potteryIds
            : access.object === "TrimPatterns"
              ? support.trimIds
              : support.songIds;
      const base = map.get(access.field);
      if (!base) throw new Error(`Missing ${access.object}.${access.field}`);
      items.set(
        declarator.name,
        factory === "createSpawnEgg"
          ? `${base}_spawn_egg`
          : factory === "createPotterySherd"
            ? `${base}_pottery_sherd`
            : factory === "createArmorTrimSmithingTemplate"
              ? `${base}_armor_trim_smithing_template`
              : `music_disc_${base}`,
      );
    }
  }

  return {
    items,
    blockItems: parseBlockItemIds(blockItemIdsSource).items,
  };
}

const CUSTOM_FACTORIES = new Set([
  "createSpawnEgg",
  "createPotterySherd",
  "createArmorTrimSmithingTemplate",
  "createMusicDisc",
]);

/** Items.java field name to the item id it registers. */
export function parseItemFieldIds(source: string | undefined, ids: ItemIdConstants): Map<string, string> {
  if (!source) return new Map();
  const body = parseJavaSource(source).rootNode.descendantsOfType("class_declaration")[0]?.childForFieldName("body");
  if (!body) return new Map();
  return parseFieldIds(
    body.namedChildren.filter(child => child.type === "field_declaration"),
    type => ITEM_TYPES.has(typeBaseName(type)),
    (name, args) => {
      const id = resolveItemIdFromArgs(args, ids);
      if (!id) throw new Error(`Items.${name} has no item id constant`);
      return id;
    },
  );
}

/** Blocks.java field name to the block item's item id, for `Blocks.X` fuel entries. */
export function parseBlockItemFieldIds(source: string | undefined, blockItemIds: BlockItemIdMaps): Map<string, string> {
  if (!source) return new Map();
  return parseFieldIds(
    parseJavaSource(source).rootNode.descendantsOfType("field_declaration"),
    type => BLOCK_TYPES.has(typeBaseName(type)),
    (_name, args) => {
      const access = findFieldAccess(args[0] ?? null, "BlockItemIds");
      if (!access) return null;
      const id = blockItemIds.items.get(access.field);
      if (!id) throw new Error(`Missing item id constant BlockItemIds.${access.field}`);
      return id;
    },
  );
}

/** Resolves the first ItemIds/BlockItemIds reference in a register/registerBlock call. */
function resolveItemIdFromArgs(args: Parser.SyntaxNode[], ids: ItemIdConstants): string | null {
  for (const arg of args) {
    const access = findFieldAccess(arg, ITEM_ID_CLASSES);
    if (!access) continue;
    const map = access.object === "ItemIds" ? ids.items : access.object === "BlockItemIds" ? ids.blockItems : undefined;
    if (!map) throw new Error(`Unsupported item id holder ${access.object}.${access.field}`);
    const id = map.get(access.field);
    if (!id) throw new Error(`Missing item id constant ${access.object}.${access.field}`);
    return id;
  }
  return null;
}

import type Parser from "tree-sitter";

import type { ModuleContext } from "#core/pipeline/module";
import { resolveTag } from "#core/tags";
import type { ItemRegistryData } from "#features/items/types";
import type { TagIdConstants, TagIdData } from "#features/shared/tag-ids";

import type { ItemIdConstants } from "./item-id-constants.ts";

export interface RepairableIds {
  itemFields: Map<string, string>;
  blockFields: Map<string, string>;
  itemIds: ItemIdConstants;
  tagIds: TagIdConstants;
}

/** The registry and tag maps shared by item parsers that resolve item references. */
export function itemRepairableIds(ctx: ModuleContext): RepairableIds {
  const registry = ctx.data<ItemRegistryData>("item.registry");
  return {
    itemFields: registry.fields,
    blockFields: registry.blockFields,
    itemIds: registry.ids,
    tagIds: ctx.data<TagIdData>("shared.tag-ids").ids,
  };
}

export function formatRepairable(node: Parser.SyntaxNode | null | undefined, ids: RepairableIds): string | null {
  if (!node) return null;

  const accesses = [node, ...node.descendantsOfType("field_access")];
  for (const access of accesses) {
    const object = access.childForFieldName("object")?.text;
    const field = access.childForFieldName("field")?.text;
    if (!field) continue;
    if (object === "ItemTags") {
      const tag = ids.tagIds.items.get(field);
      if (!tag) throw new Error(`Missing ItemTags.${field}`);
      return `#minecraft:${tag}`;
    }
    if (object === "Items" || object === "ItemIds" || object === "BlockItemIds" || object === "Blocks") {
      const item =
        object === "Items"
          ? ids.itemFields.get(field)
          : object === "Blocks"
            ? ids.blockFields.get(field)
            : object === "ItemIds"
              ? ids.itemIds.items.get(field)
              : ids.itemIds.blockItems.get(field);
      if (!item) throw new Error(`Missing ${object}.${field}`);
      return `minecraft:${item}`;
    }
  }

  if (node.type === "identifier") {
    const item = ids.itemFields.get(node.text);
    if (!item) throw new Error(`Missing Items.${node.text}`);
    return `minecraft:${item}`;
  }

  throw new Error(`Unsupported repairable reference ${node.text}`);
}

/** Expands a `#minecraft:tag` repair value into its item ids. */
export function resolveRepairable(value: string, rawTags: Map<string, string[]>): string[] {
  return value.startsWith("#") ? resolveTag(rawTags, value).toSorted() : [value];
}

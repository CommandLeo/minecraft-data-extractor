import type Parser from "tree-sitter";

import { getMethodArguments, getVariableDeclarator, parseJavaSource, stringValue } from "#core/java";
import { UnsupportedFeature, type FeatureModule } from "#core/pipeline/module";

export interface TagIdConstants {
  /** BlockTags constant name to tag path. */
  blocks: Map<string, string>;
  /** ItemTags constant name to tag path. */
  items: Map<string, string>;
}

export interface TagIdData {
  ids: TagIdConstants;
}

export const tagIdModule: FeatureModule<any> = {
  id: "shared.tag-ids",
  group: "shared",
  properties: [],
  classes: [
    { key: "blockItemTags", names: ["net/minecraft/tags/BlockItemTags"] },
    { key: "blockTags", names: ["net/minecraft/tags/BlockTags"] },
    { key: "itemTags", names: ["net/minecraft/tags/ItemTags"] },
  ],
  create(ctx) {
    const ids = parseTagIds(ctx.source("blockItemTags"), ctx.source("blockTags"), ctx.source("itemTags"));
    if (ids.blocks.size === 0 || ids.items.size === 0) {
      throw new UnsupportedFeature("tag id constants were not found");
    }
    return { data: { ids } satisfies TagIdData };
  },
};

export function parseTagIds(
  blockItemTagsSource: string | undefined,
  blockTagsSource: string | undefined,
  itemTagsSource: string | undefined,
): TagIdConstants {
  const shared = parseBlockItemTagIds(blockItemTagsSource);
  return {
    blocks: parseTagSource(blockTagsSource, shared, "block"),
    items: parseTagSource(itemTagsSource, shared, "item"),
  };
}

function* methodInvocationFields(source: string | undefined): Generator<{ name: string; value: Parser.SyntaxNode }> {
  if (!source) return;
  for (const field of parseJavaSource(source).rootNode.descendantsOfType("field_declaration")) {
    const declarator = getVariableDeclarator(field);
    if (!declarator || declarator.value.type !== "method_invocation") continue;
    yield { name: declarator.name, value: declarator.value };
  }
}

function parseBlockItemTagIds(source: string | undefined): Map<string, string> {
  const ids = new Map<string, string>();
  for (const { name, value } of methodInvocationFields(source)) {
    if (value.childForFieldName("name")?.text !== "create") continue;
    const id = stringValue(getMethodArguments(value)[0]);
    if (id) ids.set(name, id);
  }
  return ids;
}

function parseTagSource(
  source: string | undefined,
  shared: Map<string, string>,
  kind: "block" | "item",
): Map<string, string> {
  const ids = new Map<string, string>();
  for (const { name, value } of methodInvocationFields(source)) {
    const factory = value.childForFieldName("name")?.text;
    if (factory === "create" || factory === "bind") {
      const id = stringValue(getMethodArguments(value)[0]);
      if (id) ids.set(name, id);
      continue;
    }
    if (factory !== kind) continue;
    const object = value.childForFieldName("object");
    if (object?.type !== "field_access") continue;
    if (object.childForFieldName("object")?.text !== "BlockItemTags") continue;
    const tag = object.childForFieldName("field")?.text;
    const id = tag ? shared.get(tag) : undefined;
    if (id) ids.set(name, id);
  }
  return ids;
}

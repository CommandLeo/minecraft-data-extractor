import type Parser from "tree-sitter";

import {
  findFieldAccess,
  getMethodArguments,
  getVariableDeclarator,
  parseJavaSource,
  stringValue,
  typeBaseName,
} from "#core/java";
import { colorVariants, weatheringVariants } from "#core/variants";
import type { WeatheringPrefixData } from "#features/shared/weathering-prefixes";

const FACTORIES = new Set(["create", "createSimpleColored", "createSimpleCopper", "registryKey"]);

export interface BlockItemIdMaps {
  blocks: Map<string, string>;
  items: Map<string, string>;
  /** Real block ids, with color and weathering collections expanded to every variant. */
  expandedBlocks: Set<string>;
}

export interface RegisterEntry {
  fieldName: string;
  args: Parser.SyntaxNode[];
  builder: Parser.SyntaxNode;
}

/** Iterates `NAME = register(...)` field declarations and returns the field name, args and builder. */
export function parseRegisterEntries(source: string): RegisterEntry[] {
  const entries: RegisterEntry[] = [];
  for (const field of parseJavaSource(source).rootNode.descendantsOfType("field_declaration")) {
    const declarator = getVariableDeclarator(field);
    if (!declarator || declarator.value.type !== "method_invocation") continue;
    if (declarator.value.childForFieldName("name")?.text !== "register") continue;
    const args = getMethodArguments(declarator.value);
    const builder = args[1];
    if (!builder) continue;
    entries.push({ fieldName: declarator.name, args, builder });
  }
  return entries;
}

/** Parses `NAME = factory("id", ...)` constants from registry-like classes. */
export function parseRegisteredFieldIds(source: string | undefined, factoryName = "register"): Map<string, string> {
  const ids = new Map<string, string>();
  if (!source) return ids;

  for (const field of parseJavaSource(source).rootNode.descendantsOfType("field_declaration")) {
    const declarator = getVariableDeclarator(field);
    if (!declarator || declarator.value.type !== "method_invocation") continue;
    const call = declarator.value;
    if (call.childForFieldName("name")?.text !== factoryName) continue;
    const id = stringValue(getMethodArguments(call)[0]);
    if (id) ids.set(declarator.name, id);
  }
  return ids;
}

/** Parses field name -> id for declarations whose type matches, resolving each id from its arguments. */
export function parseFieldIds(
  fields: Parser.SyntaxNode[],
  matchesType: (type: Parser.SyntaxNode) => boolean,
  resolve: (name: string, args: Parser.SyntaxNode[]) => string | null,
): Map<string, string> {
  const ids = new Map<string, string>();
  for (const field of fields) {
    const type = field.childForFieldName("type");
    if (!type || !matchesType(type)) continue;
    const declarator = getVariableDeclarator(field);
    if (!declarator) continue;
    const args = declarator.value.type === "method_invocation" ? getMethodArguments(declarator.value) : [];
    const id = resolve(declarator.name, args);
    if (id) ids.set(declarator.name, id);
  }
  return ids;
}

function parseFactoryFields(
  source: string | undefined,
  onFactory: (name: string, args: Parser.SyntaxNode[]) => void,
  onByState: (name: string, id: string) => void,
): void {
  if (!source) return;
  const fields = declarations(source);
  const byState = parseByStateStrings(fields);
  for (const field of fields) {
    const declarator = getVariableDeclarator(field);
    if (!declarator) continue;
    const value = declarator.value;
    if (value.type === "method_invocation") {
      const factory = value.childForFieldName("name")?.text;
      if (factory && FACTORIES.has(factory)) {
        onFactory(declarator.name, getMethodArguments(value));
        continue;
      }
    }
    for (const identifier of value.descendantsOfType("identifier")) {
      const id = byState.get(identifier.text);
      if (id) {
        onByState(declarator.name, id);
        break;
      }
    }
  }
}

/** Parses constants whose factory's first string is the id. */
export function parseStringFactoryIds(source: string | undefined): Map<string, string> {
  const ids = new Map<string, string>();
  parseFactoryFields(
    source,
    (name, args) => {
      const id = stringValue(args[0]);
      if (id) ids.set(name, id);
    },
    (name, id) => ids.set(name, id),
  );
  return ids;
}

/** BlockItemIds carries both the block id and the block item's item id. */
export function parseBlockItemIds(
  source: string | undefined,
  variants?: { colors: readonly string[]; weathering: WeatheringPrefixData },
): BlockItemIdMaps {
  const blocks = new Map<string, string>();
  const items = new Map<string, string>();
  parseFactoryFields(
    source,
    (name, args) => {
      const block = stringValue(args[0]);
      const item = args.length >= 2 ? stringValue(args[1]) : block;
      if (block) blocks.set(name, block);
      if (item) items.set(name, item);
    },
    (name, id) => {
      blocks.set(name, id);
      items.set(name, id);
    },
  );

  const expandedBlocks = new Set(blocks.values());
  if (source && variants) {
    for (const field of declarations(source)) {
      const type = field.childForFieldName("type");
      const typeName = type ? typeBaseName(type) : "";
      if (typeName !== "ColorCollection" && typeName !== "WeatheringCopperCollection") continue;
      const declarator = getVariableDeclarator(field);
      const base = declarator ? blocks.get(declarator.name) : undefined;
      if (!base) continue;
      const expanded =
        typeName === "ColorCollection"
          ? colorVariants(base, [...variants.colors]).map(variant => variant.id)
          : weatheringVariants(base, variants.weathering.variants, variants.weathering.specialNames).map(
              variant => variant.id,
            );
      for (const id of expanded) expandedBlocks.add(id);
    }
  }

  return { blocks, items, expandedBlocks };
}

function declarations(source: string): Parser.SyntaxNode[] {
  const root = parseJavaSource(source).rootNode;
  return [...root.descendantsOfType("field_declaration"), ...root.descendantsOfType("constant_declaration")];
}

function parseByStateStrings(fields: Parser.SyntaxNode[]): Map<string, string> {
  const byState = new Map<string, string>();
  for (const field of fields) {
    const type = field.childForFieldName("type");
    if (!type || typeBaseName(type) !== "ByState") continue;
    const declarator = getVariableDeclarator(field);
    const id = declarator ? stringValue(declarator.value.descendantsOfType("string_literal")[0]) : null;
    if (declarator && id) byState.set(declarator.name, id);
  }
  return byState;
}

/** EntityTypes.java field name to actual entity id. */
export function parseEntityTypeFieldIds(source: string | undefined, ids: Map<string, string>): Map<string, string> {
  if (!source) return new Map();
  return parseFieldIds(
    parseJavaSource(source).rootNode.descendantsOfType("field_declaration"),
    type => typeBaseName(type) === "EntityType",
    (name, args) => {
      const access = findFieldAccess(args[0] ?? null, "EntityTypeIds");
      if (!access) throw new Error(`EntityTypes.${name} has no EntityTypeIds constant`);
      const id = ids.get(access.field);
      if (!id) throw new Error(`Missing EntityTypeIds.${access.field}`);
      return id;
    },
  );
}

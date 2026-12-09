import type Parser from "tree-sitter";

import { enumConstantNames, type JavaClassHeader } from "#core/classfile";
import {
  fieldName,
  getMethodArguments,
  getNumberLiteral,
  parseJavaSource,
  stringValue,
  typeBaseName,
} from "#core/java";

import { isHorizontalDirection } from "./directions.ts";

export interface ClassSources {
  source(internalName: string): string | undefined;
  /** Resolve a simple name using the source class's imports and package. */
  internalName(simpleName: string, from?: string): string | undefined;
  header(internalName: string): JavaClassHeader | null;
}

type StatePropertyKind = "boolean" | "integer" | "enum";

export interface StateProperty {
  name: string;
  kind: StatePropertyKind;
  values: string[];
  min?: number;
  enumType?: string;
  ordinalValues?: string[];
}

export interface StateSchema {
  properties: StateProperty[];
  byField: Map<string, StateProperty>;
  defaults: Map<string, string>;
  ignored: Set<string>;
}

/** Shared read-only schema for classes that have no state properties; never mutate it. */
export const EMPTY_SCHEMA: StateSchema = {
  properties: [],
  byField: new Map(),
  defaults: new Map(),
  ignored: new Set(),
};

export interface BlockStateValues {
  values: Map<string, string>;
}

/**
 * Enumeration defaults for orientation-only properties. block.collision-shapes re-includes
 * any property a shape actually reads, so this is a state-space optimization,
 * not an output contract.
 */
const ORIENTATION_PROPERTIES = new Set([
  "facing",
  "horizontal_facing",
  "facing_hopper",
  "rotation",
  "orientation",
  "hinge",
]);

/** Keyed by source set: the same class name in another JAR must not reuse this tree. */
const treeCache = new WeakMap<ClassSources, Map<string, Parser.Tree>>();
const schemaCache = new WeakMap<ClassSources, Map<string, StateSchema>>();

function parseSource(sources: ClassSources, internalName: string): Parser.Tree | null {
  let byName = treeCache.get(sources);
  if (!byName) {
    byName = new Map();
    treeCache.set(sources, byName);
  }
  const cached = byName.get(internalName);
  if (cached) return cached;
  const source = sources.source(internalName);
  if (!source) return null;
  const tree = parseJavaSource(source);
  byName.set(internalName, tree);
  return tree;
}

/** Parses a class's state schema once and caches it by internal name. */
export function getCachedSchema(
  cache: Map<string, StateSchema>,
  sources: ClassSources,
  internalName: string,
): StateSchema {
  const cached = cache.get(internalName);
  if (cached) return cached;
  const schema = parseStateSchema(sources, internalName);
  cache.set(internalName, schema);
  return schema;
}

export function parseStateSchema(sources: ClassSources, internalName: string): StateSchema {
  let byName = schemaCache.get(sources);
  if (!byName) {
    byName = new Map();
    schemaCache.set(sources, byName);
  }
  const cached = byName.get(internalName);
  if (cached) return cached;

  const properties: StateProperty[] = [];
  const byField = new Map<string, StateProperty>();
  const seen = new Set<string>();

  let current: string | null = internalName;
  while (current) {
    const tree = parseSource(sources, current);
    if (tree) {
      const method = findMethod(tree, "createBlockStateDefinition");
      if (method) {
        for (const declaredField of stateDefinitionFields(method)) {
          const property = resolveProperty(sources, current, declaredField);
          if (!property || seen.has(property.name)) continue;
          seen.add(property.name);
          properties.push(property);
          byField.set(declaredField, property);
        }
        if (method.text.includes("super.createBlockStateDefinition")) {
          const superName = sources.header(current)?.superClass;
          if (superName) {
            const parent = parseStateSchema(sources, superName);
            for (const property of parent.properties) {
              if (seen.has(property.name)) continue;
              seen.add(property.name);
              properties.push(property);
            }
            for (const [field, property] of parent.byField) if (!byField.has(field)) byField.set(field, property);
          }
        }
        break;
      }
    }
    // A class without a decompiled source can still inherit its state definition.
    current = sources.header(current)?.superClass ?? null;
  }

  const defaults = findDefaults(sources, internalName, properties, byField);
  const ignored = new Set(
    [...ORIENTATION_PROPERTIES].filter(name => properties.some(property => property.name === name)),
  );
  const schema: StateSchema = { properties, byField, defaults, ignored };
  byName.set(internalName, schema);
  return schema;
}

const methodCache = new WeakMap<Parser.Tree, Map<string, Parser.SyntaxNode | null>>();

function findMethod(tree: Parser.Tree, name: string): Parser.SyntaxNode | null {
  let byName = methodCache.get(tree);
  if (!byName) {
    byName = new Map();
    for (const method of tree.rootNode.descendantsOfType("method_declaration")) {
      const methodName = method.childForFieldName("name")?.text;
      if (methodName && !byName.has(methodName)) byName.set(methodName, method);
    }
    methodCache.set(tree, byName);
  }
  return byName.get(name) ?? null;
}

function stateDefinitionFields(method: Parser.SyntaxNode): string[] {
  const fields: string[] = [];
  const body = method.childForFieldName("body");
  if (!body) return fields;
  for (const invocation of body.descendantsOfType("method_invocation")) {
    if (invocation.childForFieldName("name")?.text !== "add") continue;
    for (const arg of getMethodArguments(invocation)) {
      // Decompilers sometimes keep the varargs array literal (`new Property[]{...}`).
      const items =
        arg.type === "array_creation_expression"
          ? (arg.descendantsOfType("array_initializer")[0]?.namedChildren ?? [])
          : [arg];
      for (const item of items) {
        const text = fieldName(item);
        if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(text)) fields.push(text);
      }
    }
  }
  return fields;
}

function resolveProperty(
  sources: ClassSources,
  className: string,
  propertyField: string,
  visited = new Set<string>(),
): StateProperty | null {
  const key = `${className}:${propertyField}`;
  if (visited.has(key)) return null;
  visited.add(key);

  let current: string | null = className;
  while (current) {
    const tree = parseSource(sources, current);
    if (!tree) break;
    const initializer = findFieldInitializer(tree, propertyField);
    if (initializer) {
      const property = propertyFromInitializer(sources, current, initializer, visited);
      if (property) return property;
      return fallbackProperty(propertyField);
    }
    current = sources.header(current)?.superClass ?? null;
  }
  return fallbackProperty(propertyField);
}

const fieldCache = new WeakMap<Parser.Tree, Map<string, Parser.SyntaxNode | null>>();

function findFieldInitializer(tree: Parser.Tree, propertyField: string): Parser.SyntaxNode | null {
  let byName = fieldCache.get(tree);
  if (!byName) {
    byName = new Map();
    for (const field of tree.rootNode.descendantsOfType("field_declaration")) {
      for (const declarator of field.namedChildren) {
        if (declarator.type !== "variable_declarator") continue;
        const name = declarator.childForFieldName("name")?.text;
        if (name && !byName.has(name)) byName.set(name, declarator.childForFieldName("value"));
      }
    }
    fieldCache.set(tree, byName);
  }
  return byName.get(propertyField) ?? null;
}

function propertyFromInitializer(
  sources: ClassSources,
  className: string,
  initializer: Parser.SyntaxNode,
  visited: Set<string>,
): StateProperty | null {
  if (initializer.type === "field_access") {
    const object = initializer.childForFieldName("object")?.text ?? "";
    const field = initializer.childForFieldName("field")?.text ?? "";
    if (object === "this") return resolveProperty(sources, className, field, visited);
    const owner = sources.internalName(object, className);
    if (owner) return resolveProperty(sources, owner, field, visited);
    return fallbackProperty(field);
  }

  if (initializer.type === "method_invocation") {
    const name = initializer.childForFieldName("name")?.text;
    const args = getMethodArguments(initializer);
    if (name === "create") {
      const owner = initializer.childForFieldName("object")?.text ?? "";
      const propertyName = stringValue(args[0]);
      if (!propertyName) return null;
      if (owner.includes("BooleanProperty")) {
        return { name: propertyName, kind: "boolean", values: ["false", "true"] };
      }
      if (owner.includes("IntegerProperty")) {
        const min = getNumberLiteral(args[1]) ?? 0;
        const max = getNumberLiteral(args[2]) ?? min;
        const values: string[] = [];
        for (let value = min; value <= max; value++) values.push(String(value));
        return { name: propertyName, kind: "integer", values, min };
      }
      if (owner.includes("EnumProperty")) {
        return enumProperty(sources, className, propertyName, args);
      }
    }
  }

  return null;
}

function enumProperty(
  sources: ClassSources,
  className: string,
  propertyName: string,
  args: Parser.SyntaxNode[],
): StateProperty {
  const classLiteral = args[1]?.descendantsOfType("class_literal")[0];
  const enumType = classLiteral?.namedChildren[0];
  const enumSimple = enumType ? typeBaseName(enumType) : "";
  const enumName = sources.internalName(enumSimple, className);
  const all = enumName ? enumConstantNames(sources.header(enumName)) : [];
  let values = all.length > 0 ? all : ["none", "false", "true"];

  const filter = args.slice(2);
  if (filter.length > 0) {
    const text = filter.map(node => node.text).join(",");
    if (text.includes("Plane.HORIZONTAL") || text.includes("Direction.Plane.HORIZONTAL")) {
      values = values.filter(isHorizontalDirection);
    } else if (text.includes("!=")) {
      const excluded = filter
        .flatMap(node => node.descendantsOfType("field_access"))
        .map(node => node.childForFieldName("field")?.text.toLowerCase() ?? "")
        .filter(Boolean);
      if (excluded.length > 0) values = values.filter(value => !excluded.includes(value));
    } else if (filter.some(node => node.type === "field_access")) {
      const included = filter
        .filter(node => node.type === "field_access")
        .map(node => node.childForFieldName("field")?.text.toLowerCase() ?? "")
        .filter(Boolean);
      if (included.length > 0) values = values.filter(value => included.includes(value));
    }
  }

  return {
    name: propertyName,
    kind: "enum",
    values: values.length > 0 ? values : ["none"],
    enumType: enumName ?? enumSimple,
    ordinalValues: all.length > 0 ? all : values,
  };
}

function fallbackProperty(propertyField: string): StateProperty {
  return { name: propertyField.toLowerCase(), kind: "boolean", values: ["false", "true"] };
}

/** Keyed by source set: default states can change between versions for the same class name. */
const declaredDefaultsCache = new WeakMap<ClassSources, Map<string, Array<[string, string]>>>();

/** `registerDefaultState` assignments declared by one class, in source order. */
function declaredDefaults(sources: ClassSources, internalName: string): Array<[string, string]> {
  let byName = declaredDefaultsCache.get(sources);
  if (!byName) {
    byName = new Map();
    declaredDefaultsCache.set(sources, byName);
  }
  const cached = byName.get(internalName);
  if (cached) return cached;
  const pairs: Array<[string, string]> = [];
  const tree = parseSource(sources, internalName);
  if (tree) {
    for (const invocation of tree.rootNode.descendantsOfType("method_invocation")) {
      if (invocation.childForFieldName("name")?.text !== "registerDefaultState") continue;
      for (const setValue of invocation.descendantsOfType("method_invocation")) {
        if (setValue.childForFieldName("name")?.text !== "setValue") continue;
        const args = getMethodArguments(setValue);
        const field = args[0] ? fieldName(args[0]) : "";
        const value = stateValueText(args[1]);
        if (value !== null) pairs.push([field, value]);
      }
    }
  }
  byName.set(internalName, pairs);
  return pairs;
}

function findDefaults(
  sources: ClassSources,
  internalName: string,
  properties: StateProperty[],
  byField: Map<string, StateProperty>,
): Map<string, string> {
  const defaults = new Map<string, string>();
  let current: string | null = internalName;
  while (current) {
    for (const [field, value] of declaredDefaults(sources, current)) {
      const property = byField.get(field) ?? properties.find(p => p.name === field.toLowerCase());
      if (!property) continue;
      defaults.set(property.name, value);
    }
    current = sources.header(current)?.superClass ?? null;
  }

  for (const property of properties) {
    if (defaults.has(property.name)) continue;
    if (property.kind === "boolean") defaults.set(property.name, "false");
    else if (property.kind === "integer") defaults.set(property.name, String(property.min ?? 0));
    else defaults.set(property.name, property.values[0] ?? "none");
  }
  return defaults;
}

function stateValueText(node: Parser.SyntaxNode | undefined): string | null {
  if (!node) return null;
  const literal = getNumberLiteral(node);
  if (literal !== null) return String(literal);
  const text = node.text;
  if (text === "true" || text === "false") return text;
  if (node.type === "field_access") return node.childForFieldName("field")?.text.toLowerCase() ?? null;
  return fieldName(node).toLowerCase();
}

export function enumerateStates(schema: StateSchema): BlockStateValues[] {
  const varying = schema.properties.filter(property => !schema.ignored.has(property.name));
  const states: BlockStateValues[] = [];
  const values = new Map<string, string>();

  for (const property of schema.properties) {
    if (schema.ignored.has(property.name)) {
      values.set(property.name, schema.defaults.get(property.name) ?? property.values[0] ?? "");
    }
  }

  const walk = (index: number): void => {
    if (index >= varying.length) {
      states.push({ values: new Map(values) });
      return;
    }
    const property = varying[index]!;
    for (const value of property.values) {
      values.set(property.name, value);
      walk(index + 1);
    }
  };

  walk(0);
  return states;
}

/** Enumerates only the named properties; every other property keeps its default. */
export function enumerateStatesFor(
  schema: StateSchema,
  propertyNames: Iterable<string>,
  base: Map<string, string> = defaultState(schema).values,
): BlockStateValues[] {
  const names = new Set(propertyNames);
  const properties = schema.properties.filter(property => names.has(property.name));
  const states: BlockStateValues[] = [];
  const values = new Map(base);

  const walk = (index: number): void => {
    if (index >= properties.length) {
      states.push({ values: new Map(values) });
      return;
    }
    const property = properties[index]!;
    for (const value of property.values) {
      values.set(property.name, value);
      walk(index + 1);
    }
  };

  walk(0);
  return states;
}

export function defaultState(schema: StateSchema): BlockStateValues {
  const values = new Map<string, string>();
  for (const property of schema.properties) {
    values.set(property.name, schema.defaults.get(property.name) ?? property.values[0] ?? "");
  }
  return { values };
}

export function stateKey(state: BlockStateValues, properties: StateProperty[]): string {
  return properties.map(property => `${property.name}=${state.values.get(property.name) ?? ""}`).join(",");
}

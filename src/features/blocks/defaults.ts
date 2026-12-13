import type Parser from "tree-sitter";

import { getNumberLiteral, getVariableDeclarator, parseJavaSource } from "#core/java";

import type { PropertyDefault } from "./types.ts";

/** A numeric or boolean default, or the fallback when the field is missing or has another kind. */
export function propertyDefault<T extends number | boolean>(
  defaults: ReadonlyMap<string, PropertyDefault>,
  name: string,
  fallback: T,
): T {
  const value = defaults.get(name);
  return value && value.kind === typeof fallback ? (value.value as T) : fallback;
}

/** Reads the default field initializers of BlockBehaviour.Properties. */
export function parseBlockPropertyDefaults(source: string | undefined): Map<string, PropertyDefault> {
  const defaults = new Map<string, PropertyDefault>();
  if (!source) return defaults;
  const tree = parseJavaSource(source);
  const propertiesClass = tree.rootNode
    .descendantsOfType("class_declaration")
    .find(c => c.childForFieldName("name")?.text === "Properties");
  if (!propertiesClass) return defaults;

  for (const field of propertiesClass.descendantsOfType("field_declaration")) {
    const declarator = getVariableDeclarator(field);
    if (!declarator) continue;
    defaults.set(declarator.name, parseDefaultValue(declarator.value));
  }
  return defaults;
}

function parseDefaultValue(node: Parser.SyntaxNode): PropertyDefault {
  const number = getNumberLiteral(node);
  if (number !== null) return { kind: "number", value: number };
  if (node.type === "true" || node.type === "false") {
    return { kind: "boolean", value: node.type === "true" };
  }
  if (node.type === "field_access") {
    const field = node.childForFieldName("field")?.text;
    const object = node.childForFieldName("object")?.text;
    if (field) return { kind: "enum", value: field.toLowerCase(), object, field };
  }
  return { kind: "other" };
}

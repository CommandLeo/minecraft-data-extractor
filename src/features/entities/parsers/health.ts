import type Parser from "tree-sitter";

import { findMethodDeclaration, getMethodArguments, getNumberLiteral, parseJavaSource } from "#core/java";

interface DefaultAttributesEntry {
  className: string;
  methodName: string;
}

/** Parses `.put(EntityTypes.ZOMBIE, Zombie.createAttributes().build())` entries. */
export function parseDefaultAttributes(
  source: string,
  fieldIds: Map<string, string>,
): Map<string, DefaultAttributesEntry> {
  const tree = parseJavaSource(source);
  const entries = new Map<string, DefaultAttributesEntry>();

  for (const call of tree.rootNode.descendantsOfType("method_invocation")) {
    if (call.childForFieldName("name")?.text !== "put") continue;
    const args = getMethodArguments(call);
    const [idNode, supplierNode] = args;
    if (!idNode || !supplierNode) continue;

    const field = entityTypeConstant(idNode);
    if (!field) continue;
    const id = fieldIds.get(field);
    if (!id) throw new Error(`Missing EntityTypes.${field}`);
    const factory = attributeFactory(supplierNode);
    if (!factory) continue;
    entries.set(id, factory);
  }

  return entries;
}

function attributeFactory(supplier: Parser.SyntaxNode): DefaultAttributesEntry | null {
  if (supplier.type !== "method_invocation" || supplier.childForFieldName("name")?.text !== "build") return null;
  if (getMethodArguments(supplier).length !== 0) return null;
  const inner = supplier.childForFieldName("object");
  if (inner?.type !== "method_invocation") return null;
  const methodName = inner.childForFieldName("name")?.text;
  if (!methodName || getMethodArguments(inner).length !== 0) return null;
  const target = inner.childForFieldName("object");
  if (!target) return null;
  const className = target.type === "field_access" ? target.childForFieldName("field")?.text : target.text;
  return className ? { className, methodName } : null;
}

function entityTypeConstant(node: Parser.SyntaxNode): string | null {
  const access = node.type === "field_access" ? node : node.descendantsOfType("field_access")[0];
  if (access?.childForFieldName("object")?.text !== "EntityTypes") return null;
  return access.childForFieldName("field")?.text ?? null;
}

/** Reads the MAX_HEALTH argument from a static attribute factory method, if present. */
export function parseMaxHealth(source: string, methodName: string): number | null {
  const tree = parseJavaSource(source);
  const method = findMethodDeclaration(tree, methodName);
  const body = method?.childForFieldName("body");
  if (!body) return null;

  for (const call of body.descendantsOfType("method_invocation")) {
    if (call.childForFieldName("name")?.text !== "add") continue;
    const [attribute, valueNode] = getMethodArguments(call);
    if (!attribute || !valueNode || !isMaxHealth(attribute)) continue;
    const value = getNumberLiteral(valueNode);
    if (value !== null) return value;
  }
  return null;
}

function isMaxHealth(node: Parser.SyntaxNode): boolean {
  const access = node.type === "field_access" ? node : node.descendantsOfType("field_access")[0];
  if (!access) return false;
  return (
    access.childForFieldName("object")?.text === "Attributes" &&
    access.childForFieldName("field")?.text === "MAX_HEALTH"
  );
}

/** True when a class randomizes max health on spawn, as the horse family does. */
export function hasRandomizedHealth(source: string): boolean {
  const tree = parseJavaSource(source);
  for (const method of tree.rootNode.descendantsOfType("method_declaration")) {
    if (method.childForFieldName("name")?.text !== "randomizeAttributes") continue;
    const body = method.childForFieldName("body");
    if (!body) continue;
    if (!body.text.includes("generateMaxHealth")) continue;
    if (body.descendantsOfType("field_access").some(isMaxHealth)) return true;
  }
  return false;
}

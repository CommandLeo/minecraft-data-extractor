import type Parser from "tree-sitter";

import {
  applyBinaryOperator,
  findMethodDeclaration,
  getBinaryOperands,
  getMethodArguments,
  getNumberLiteral,
  parseJavaSource,
  unwrapExpression,
} from "#core/java";
import type { NumberRange } from "#types/value";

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

/** True when a class randomizes max health on spawn with `generateMaxHealth(random::nextInt)`. */
export function hasRandomizedHealth(source: string): boolean {
  const tree = parseJavaSource(source);
  const cached = randomizedHealthCache.get(tree);
  if (cached !== undefined) return cached;

  const result = tree.rootNode.descendantsOfType("method_declaration").some(method => {
    if (method.childForFieldName("name")?.text !== "randomizeAttributes") return false;
    const body = method.childForFieldName("body");
    if (!body) return false;
    const call = body
      .descendantsOfType("method_invocation")
      .find(candidate => candidate.childForFieldName("name")?.text === "generateMaxHealth");
    const provider = call ? getMethodArguments(call)[0] : null;
    if (provider?.type !== "method_reference" || !provider.text.endsWith("::nextInt")) return false;
    return body.descendantsOfType("field_access").some(isMaxHealth);
  });

  randomizedHealthCache.set(tree, result);
  return result;
}

/** Reads the range produced by `generateMaxHealth(random::nextInt)` from its expression. */
export function parseGeneratedHealthRange(source: string): NumberRange | null {
  const tree = parseJavaSource(source);
  const expression = findMethodDeclaration(tree, "generateMaxHealth")
    ?.childForFieldName("body")
    ?.descendantsOfType("return_statement")[0]?.namedChildren[0];
  if (!expression) return null;

  const min = evaluateGeneratedHealth(expression, false);
  const max = evaluateGeneratedHealth(expression, true);
  return min !== null && max !== null && min <= max ? [min, max] : null;
}

/** Bounds of an `IntUnaryOperator` call: 0 at the minimum, bound - 1 at the maximum. */
function evaluateGeneratedHealth(node: Parser.SyntaxNode, maximum: boolean): number | null {
  const expression = unwrapExpression(node);
  const literal = getNumberLiteral(expression);
  if (literal !== null) return literal;

  if (expression.type === "method_invocation" && expression.childForFieldName("name")?.text === "applyAsInt") {
    const bound = getNumberLiteral(getMethodArguments(expression)[0]);
    if (bound === null || bound <= 0) return null;
    return maximum ? bound - 1 : 0;
  }

  const binary = getBinaryOperands(expression);
  if (!binary) return null;
  const left = evaluateGeneratedHealth(binary.left, maximum);
  const right = evaluateGeneratedHealth(binary.right, maximum);
  return left === null || right === null ? null : applyBinaryOperator(binary.operator, left, right);
}

const randomizedHealthCache = new WeakMap<Parser.Tree, boolean>();

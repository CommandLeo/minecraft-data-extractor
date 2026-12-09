import type Parser from "tree-sitter";

import { findMethodDeclaration, getBinaryOperands, getMethodArguments, getVariableDeclarator } from "#core/java";
import { buildConditionalMap } from "#features/blocks/shapes/conditions";
import type { ConditionalBoolean } from "#types/block";

import { evaluateBooleanExpression } from "./evaluators.ts";

/**
 * Evaluates a source predicate that only depends on block-state booleans.
 * Returns undefined when the predicate reads the level or a block entity.
 */
export function evaluateStatePredicate(
  node: Parser.SyntaxNode | null | undefined,
  blocksTree: Parser.Tree | undefined,
): ConditionalBoolean | undefined {
  if (!node) return undefined;
  const resolved = resolvePredicate(node, blocksTree, new Set());
  if (!resolved) return undefined;

  const direct = evaluateBoolean(resolved, new Map());
  if (direct !== null) return direct;

  const properties = referencedProperties(resolved);
  if (properties.length === 0) return undefined;

  const entries: Array<{ values: ReadonlyMap<string, string>; value: boolean }> = [];
  const walk = (index: number, values: Map<string, boolean>) => {
    if (index >= properties.length) {
      const value = evaluateBoolean(resolved, values);
      if (value === null) return;
      const stateValues = new Map<string, string>();
      for (const [property, flag] of values) stateValues.set(property, String(flag));
      entries.push({ values: stateValues, value });
    } else {
      const property = properties[index]!;
      values.set(property, false);
      walk(index + 1, values);
      values.set(property, true);
      walk(index + 1, values);
    }
  };
  walk(0, new Map());

  if (entries.length === 0) return undefined;
  return buildConditionalMap(entries);
}

function resolvePredicate(
  node: Parser.SyntaxNode,
  blocksTree: Parser.Tree | undefined,
  seen: Set<string>,
): Parser.SyntaxNode | null {
  if (node.type === "parenthesized_expression") {
    const inner = node.namedChildren[0];
    return inner ? resolvePredicate(inner, blocksTree, seen) : null;
  }
  if (node.type === "true" || node.type === "false") return node;
  if (node.type === "lambda_expression") {
    return node.childForFieldName("body") ?? node.namedChildren[1] ?? null;
  }
  const binary = getBinaryOperands(node);
  if (binary) {
    const a = resolvePredicate(binary.left, blocksTree, seen);
    const b = resolvePredicate(binary.right, blocksTree, seen);
    if (!a || !b) return null;
    return node;
  }
  if (node.type === "method_reference") {
    const name = node.text.split("::").pop();
    const method = name ? findMethodDeclaration(blocksTree, name) : null;
    const returned = method?.childForFieldName("body")?.descendantsOfType("return_statement")[0]?.namedChildren[0];
    return returned ? resolvePredicate(returned, blocksTree, seen) : null;
  }
  if (node.type === "identifier" || node.type === "field_access") {
    const name = node.childForFieldName("field")?.text ?? node.text;
    if (seen.has(name)) return null;
    seen.add(name);
    const field = findField(blocksTree, name);
    const initializer = field ? getVariableDeclarator(field)?.value : undefined;
    return initializer ? resolvePredicate(initializer, blocksTree, seen) : null;
  }
  return node;
}

function evaluateBoolean(node: Parser.SyntaxNode, values: Map<string, boolean>): boolean | null {
  return evaluateBooleanExpression(node, leaf => {
    if (leaf.type !== "method_invocation" || leaf.childForFieldName("name")?.text !== "getValue") return null;
    const property = propertyName(leaf);
    return property ? (values.get(property) ?? null) : null;
  });
}

function referencedProperties(node: Parser.SyntaxNode): string[] {
  const properties = new Set<string>();
  for (const invocation of node.descendantsOfType("method_invocation")) {
    if (invocation.childForFieldName("name")?.text !== "getValue") continue;
    const property = propertyName(invocation);
    if (property) properties.add(property);
  }
  return [...properties];
}

function propertyName(invocation: Parser.SyntaxNode): string | null {
  const arg = getMethodArguments(invocation)[0];
  const field = arg?.childForFieldName("field")?.text ?? (arg?.type === "identifier" ? arg.text : undefined);
  return field ? field.toLowerCase() : null;
}

function findField(tree: Parser.Tree | undefined, name: string): Parser.SyntaxNode | null {
  if (!tree) return null;
  return (
    tree.rootNode.descendantsOfType("field_declaration").find(field => {
      return getVariableDeclarator(field)?.name === name;
    }) ?? null
  );
}

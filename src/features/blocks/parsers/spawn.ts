import type Parser from "tree-sitter";

import { findMethodDeclaration } from "#core/java";
import type { SpawnRule } from "#types/block";

/** Reads the entity restrictions of a BlockBehaviour.Properties.isValidSpawn predicate. */
export function parseSpawnRule(
  node: Parser.SyntaxNode | null | undefined,
  blocksTree: Parser.Tree | undefined,
  entityIds: Map<string, string>,
): SpawnRule | null {
  if (!node) return null;
  if (node.type === "method_reference") return ruleFromMethodReference(node, blocksTree, entityIds);
  const body = node.type === "lambda_expression" ? (node.childForFieldName("body") ?? node.namedChildren[1]) : node;
  return body ? ruleFromExpression(body, entityIds) : null;
}

function ruleFromMethodReference(
  node: Parser.SyntaxNode,
  blocksTree: Parser.Tree | undefined,
  entityIds: Map<string, string>,
): SpawnRule | null {
  const name = node.text.split("::").pop();
  if (name === "never") return { kind: "never" };
  if (name === "always") return { kind: "always" };
  const method = name ? findMethodDeclaration(blocksTree, name) : null;
  const expression = method?.childForFieldName("body")?.descendantsOfType("return_statement")[0]?.namedChildren[0];
  if (!expression) throw new Error(`Unsupported isValidSpawn predicate ${node.text}`);
  return ruleFromExpression(expression, entityIds);
}

function ruleFromExpression(expression: Parser.SyntaxNode, entityIds: Map<string, string>): SpawnRule | null {
  const ids: string[] = [];
  for (const access of expression.descendantsOfType("field_access")) {
    if (access.childForFieldName("object")?.text !== "EntityTypes") continue;
    const field = access.childForFieldName("field")?.text;
    if (!field) continue;
    const id = entityIds.get(field);
    if (!id) throw new Error(`Missing EntityTypes.${field}`);
    ids.push(`minecraft:${id}`);
  }
  if (ids.length > 0) return { kind: "entities", ids: [...new Set(ids)] };
  if (expression.text.includes(".fireImmune()")) return { kind: "fireImmune" };
  if (expression.text.includes("isFaceSturdy") && expression.text.includes("getLightEmission")) return null;
  throw new Error(`Unsupported isValidSpawn predicate ${expression.text}`);
}

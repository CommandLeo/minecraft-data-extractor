import type Parser from "tree-sitter";

import { getMethodArguments, parseJavaSource } from "#core/java";
import type { ConditionalValue } from "#types/entity";

export function returnsTrue(source: string, methodName: string): boolean {
  const body = methodBody(source, methodName);
  if (!body) return false;
  return body.descendantsOfType("return_statement").some(statement => statement.namedChildren[0]?.type === "true");
}

/** True when every return in the override is a literal false, so the method can never be true. */
export function alwaysReturnsFalse(source: string, methodName: string): boolean {
  const body = methodBody(source, methodName);
  if (!body) return false;
  const returns = body.descendantsOfType("return_statement");
  return returns.length > 0 && returns.every(statement => statement.namedChildren[0]?.type === "false");
}

/** True when getControllingPassenger() can return a Player, as the Happy Ghast does with a harness. */
export function controlsPlayer(source: string): boolean {
  const body = methodBody(source, "getControllingPassenger");
  return body?.text.includes("Player") ?? false;
}

export function callsWithTrue(source: string, methodName: string): boolean {
  return invocationsNamed(parseJavaSource(source), methodName).some(
    call => getMethodArguments(call)[0]?.type === "true",
  );
}

export function callsMethod(source: string, methodName: string): boolean {
  return invocationsNamed(parseJavaSource(source), methodName).length > 0;
}

type LeashableOverride = boolean | "hasBodyItem" | "enemy";

/** Reads a canBeLeashed() override: true, false, the Mob default, or Sulfur Cube's conditional. */
export function parseLeashable(source: string): LeashableOverride | null {
  const body = methodBody(source, "canBeLeashed");
  if (!body) return null;
  if (body.text.includes("hasBodyItem")) return "hasBodyItem";
  if (body.text.includes("instanceof Enemy")) return "enemy";

  for (const statement of body.descendantsOfType("return_statement")) {
    const value = statement.namedChildren[0];
    if (value?.type === "true") return true;
    if (value?.type === "false") return false;
  }
  return null;
}

/** Reads an override that changes the can_breathe_under_water tag value. */
export function parseBreatheOverride(source: string, tagValue: boolean): ConditionalValue<boolean> | null {
  const body = methodBody(source, "canBreatheUnderwater");
  if (!body) return null;
  if (body.text.includes("hasBodyItem")) {
    return { "hasBodyItem=false": tagValue, "hasBodyItem=true": true };
  }
  if (body.text.includes("isBaby")) {
    return { "baby=false": tagValue, "baby=true": true };
  }

  for (const statement of body.descendantsOfType("return_statement")) {
    const value = statement.namedChildren[0];
    if (value?.type === "true") return true;
    if (value?.type === "false") return false;
  }
  return null;
}

function methodBody(source: string, methodName: string): Parser.SyntaxNode | null {
  const tree = parseJavaSource(source);
  let cache = methodBodyCache.get(tree);
  if (!cache) {
    cache = new Map();
    methodBodyCache.set(tree, cache);
  }
  if (cache.has(methodName)) return cache.get(methodName) ?? null;
  const method = tree.rootNode
    .descendantsOfType("method_declaration")
    .find(candidate => candidate.childForFieldName("name")?.text === methodName);
  const body = method?.childForFieldName("body") ?? null;
  cache.set(methodName, body);
  return body;
}

function invocationsNamed(tree: Parser.Tree, methodName: string): Parser.SyntaxNode[] {
  let cache = invocationCache.get(tree);
  if (!cache) {
    cache = new Map();
    invocationCache.set(tree, cache);
  }
  const cached = cache.get(methodName);
  if (cached) return cached;
  const calls = tree.rootNode
    .descendantsOfType("method_invocation")
    .filter(call => call.childForFieldName("name")?.text === methodName);
  cache.set(methodName, calls);
  return calls;
}

const methodBodyCache = new WeakMap<Parser.Tree, Map<string, Parser.SyntaxNode | null>>();
const invocationCache = new WeakMap<Parser.Tree, Map<string, Parser.SyntaxNode[]>>();

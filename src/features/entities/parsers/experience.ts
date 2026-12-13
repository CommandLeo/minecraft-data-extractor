import {
  evaluateIntExpression,
  findMethodDeclaration,
  getMethodArguments,
  getNumberLiteral,
  getVariableDeclarator,
  parseJavaSource,
} from "#core/java";
import { rangeSet } from "#core/number-set";
import type { NumericSet } from "#types/value";

/** Reads the first deterministic `this.xpReward = N` assignment in a class. */
export function parseXpReward(source: string): number | null {
  const tree = parseJavaSource(source);
  let cached = xpRewardCache.get(tree);
  if (cached !== undefined) return cached;
  let result: number | null = null;
  for (const assignment of tree.rootNode.descendantsOfType("assignment_expression")) {
    const left = assignment.childForFieldName("left");
    const right = assignment.childForFieldName("right");
    if (left?.text !== "this.xpReward" && left?.text !== "xpReward") continue;
    const value = getNumberLiteral(right);
    if (value !== null) {
      result = value;
      break;
    }
  }
  xpRewardCache.set(tree, result);
  return result;
}

/** Animals and water animals roll 1-3 XP in getBaseExperienceReward. */
export function hasAnimalXp(source: string): boolean {
  const tree = parseJavaSource(source);
  const cached = animalXpCache.get(tree);
  if (cached !== undefined) return cached;
  const method = tree.rootNode
    .descendantsOfType("method_declaration")
    .find(candidate => candidate.childForFieldName("name")?.text === "getBaseExperienceReward");
  const body = method?.childForFieldName("body");
  const result =
    body != null &&
    body
      .descendantsOfType("return_statement")
      .some(statement => /^1\s*\+\s*(this\.)?random\.nextInt\(3\)$/.test(statement.namedChildren[0]?.text ?? ""));
  animalXpCache.set(tree, result);
  return result;
}

/**
 * Reads the possible XP from a death animation: a local awarded through
 * `ExperienceOrb.award`, including its conditional assignments (ender dragon).
 */
export function parseDeathXp(source: string): NumericSet | null {
  const tree = parseJavaSource(source);
  const cached = deathXpCache.get(tree);
  if (cached !== undefined) return cached;
  const result = readDeathXp(tree);
  deathXpCache.set(tree, result);
  return result;
}

function readDeathXp(tree: ReturnType<typeof parseJavaSource>): NumericSet | null {
  const method = findMethodDeclaration(tree, "tickDeath");
  const body = method?.childForFieldName("body");
  if (!body) return null;

  const awarded = new Set<string>();
  for (const call of body.descendantsOfType("method_invocation")) {
    if (call.childForFieldName("name")?.text !== "award") continue;
    if (call.childForFieldName("object")?.text !== "ExperienceOrb") continue;
    const amount = getMethodArguments(call)[2];
    if (!amount) continue;
    for (const identifier of amount.descendantsOfType("identifier")) awarded.add(identifier.text);
  }

  const declaration = body.descendantsOfType("local_variable_declaration").find(candidate => {
    const declarator = getVariableDeclarator(candidate);
    return declarator !== null && awarded.has(declarator.name);
  });
  const declarator = declaration ? getVariableDeclarator(declaration) : null;
  if (!declarator) return null;

  const values = [evaluateIntExpression(declarator.value)].filter((value): value is number => value !== null);
  for (const assignment of body.descendantsOfType("assignment_expression")) {
    if (assignment.childForFieldName("left")?.text !== declarator.name) continue;
    const value = evaluateIntExpression(assignment.childForFieldName("right"));
    if (value !== null) values.push(value);
  }
  return values.length > 0 ? rangeSet(...(values as [number, ...number[]])) : null;
}

const xpRewardCache = new WeakMap<import("tree-sitter").Tree, number | null>();
const animalXpCache = new WeakMap<import("tree-sitter").Tree, boolean>();
const deathXpCache = new WeakMap<import("tree-sitter").Tree, NumericSet | null>();

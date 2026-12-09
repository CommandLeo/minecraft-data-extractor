import { getNumberLiteral, parseJavaSource } from "#core/java";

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

const xpRewardCache = new WeakMap<import("tree-sitter").Tree, number | null>();
const animalXpCache = new WeakMap<import("tree-sitter").Tree, boolean>();

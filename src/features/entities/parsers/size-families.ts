import type Parser from "tree-sitter";

import type { ClassHierarchy } from "#core/classfile";
import {
  evaluateIntExpression,
  findFieldAccess,
  findMethodDeclaration,
  getMethodArguments,
  getNumberLiteral,
  getVariableDeclarator,
  parameterNames,
  parseJavaSource,
  unwrapExpression,
} from "#core/java";
import { rangeSet } from "#core/number-set";
import type { XpDropValue } from "#types/entity";

export interface SizeFamily {
  sizes: number[];
  health: number[] | null;
  armor: number[] | null;
  attackDamage: number[] | null;
  xp: XpDropValue[] | null;
}

type SizeHierarchy = Pick<ClassHierarchy, "superClass" | "methodNames">;

interface LocatedMethod {
  method: Parser.SyntaxNode;
}

interface SpawnSizes {
  sizes: number[];
  babySizes: Map<number, boolean>;
}

const familyCaches = new WeakMap<SizeHierarchy, Map<string, SizeFamily | null>>();

/** Shares parsed size families between modules working on the same class hierarchy. */
export function createSizeFamilyResolver(
  hierarchy: SizeHierarchy,
  sourceOf: (internalName: string) => string | undefined,
): (className: string) => SizeFamily | null {
  let cache = familyCaches.get(hierarchy);
  if (!cache) {
    cache = new Map();
    familyCaches.set(hierarchy, cache);
  }
  return (className: string): SizeFamily | null => {
    if (cache.has(className)) return cache.get(className) ?? null;
    const family = parseSizeFamily(className, hierarchy, sourceOf);
    cache.set(className, family);
    return family;
  };
}

/**
 * Reads the cube-mob size family from source: `getDefaultDimensions` must scale by
 * `getSize()`, natural sizes come from `setSpawnSize`, and size-dependent health and XP
 * from `setCubeMobHealth`, `setSize` and `getBaseExperienceReward`.
 */
export function parseSizeFamily(
  className: string,
  hierarchy: SizeHierarchy,
  sourceOf: (internalName: string) => string | undefined,
): SizeFamily | null {
  const find = (name: string): LocatedMethod | null => {
    for (let current: string | null = className; current; current = hierarchy.superClass(current)) {
      if (!hierarchy.methodNames(current)?.has(name)) continue;
      const source = sourceOf(current);
      const method = source ? findMethodDeclaration(parseJavaSource(source), name) : null;
      if (method) return { method };
    }
    return null;
  };

  if (!scalesBySize(find("getDefaultDimensions"))) return null;
  const spawn = parseSpawnSizes(find("setSpawnSize"));
  if (!spawn || spawn.sizes.length === 0) return null;

  const setSize = find("setSize");
  const attributes = parseAttributes(setSize, spawn.sizes);
  return {
    sizes: spawn.sizes,
    health: parseHealth(find("setCubeMobHealth"), spawn.sizes),
    armor: attributes.armor,
    attackDamage: attributes.attackDamage,
    xp: parseXp(setSize, find("getBaseExperienceReward"), spawn),
  };
}

function scalesBySize(method: LocatedMethod | null): boolean {
  const body = method?.method.childForFieldName("body");
  if (!body) return false;
  return body.descendantsOfType("method_invocation").some(call => {
    if (call.childForFieldName("name")?.text !== "scale") return false;
    const argument = getMethodArguments(call)[0];
    return argument !== undefined && unwrapExpression(argument).childForFieldName("name")?.text === "getSize";
  });
}

function parseSpawnSizes(method: LocatedMethod | null): SpawnSizes | null {
  const body = method?.method.childForFieldName("body");
  if (!body) return null;
  const locals = localVariables(body);
  const sizes = new Set<number>();
  const babySizes = new Map<number, boolean>();

  const walk = (node: Parser.SyntaxNode, baby: boolean): void => {
    if (node.type === "if_statement") {
      const condition = node.childForFieldName("condition")?.text ?? "";
      const isBaby = babyCondition(condition);
      const consequence = node.childForFieldName("consequence");
      const alternative = node.childForFieldName("alternative");
      if (isBaby === null) {
        if (consequence) walk(consequence, baby);
        if (alternative) walk(alternative, baby);
      } else {
        if (consequence) walk(consequence, isBaby);
        if (alternative) walk(alternative, !isBaby);
      }
      return;
    }
    if (node.type === "method_invocation" && node.childForFieldName("name")?.text === "setSize") {
      const argument = getMethodArguments(node)[0];
      for (const size of argument ? possibleValues(argument, locals) : []) {
        sizes.add(size);
        babySizes.set(size, baby);
      }
      return;
    }
    for (const child of node.namedChildren) walk(child, baby);
  };
  walk(body, false);

  return sizes.size > 0 ? { sizes: [...sizes].toSorted((a, b) => a - b), babySizes } : null;
}

/** Whether the consequence branch means "baby", or null when the condition is not a baby check. */
function babyCondition(condition: string): boolean | null {
  if (!condition.includes("isBaby()")) return null;
  const negated = /!\s*(?:this\.)?isBaby\(\)/.test(condition) || /isBaby\(\)\s*==\s*false/.test(condition);
  return !negated;
}

function parseHealth(method: LocatedMethod | null, sizes: number[]): number[] | null {
  return attributeValues(method, sizes, "MAX_HEALTH");
}

function parseAttributes(
  method: LocatedMethod | null,
  sizes: number[],
): { armor: number[] | null; attackDamage: number[] | null } {
  return {
    armor: attributeValues(method, sizes, "ARMOR"),
    attackDamage: attributeValues(method, sizes, "ATTACK_DAMAGE"),
  };
}

function attributeValues(method: LocatedMethod | null, sizes: number[], field: string): number[] | null {
  const body = method?.method.childForFieldName("body");
  if (!body || !method) return null;

  const call = body
    .descendantsOfType("method_invocation")
    .filter(candidate => candidate.childForFieldName("name")?.text === "setBaseValue")
    .find(candidate => findFieldAccess(candidate, "Attributes")?.field === field);
  const argument = call ? getMethodArguments(call)[0] : null;
  if (!argument) return null;
  return evaluateForSizes(method, sizes, argument);
}

function evaluateForSizes(method: LocatedMethod, sizes: number[], expression: Parser.SyntaxNode): number[] | null {
  const variables = stateVariables(method);
  const values = sizes.map(size => {
    for (const name of variables.keys()) variables.set(name, size);
    return evaluateIntExpression(expression, variables);
  });
  return values.every(value => value !== null) ? (values as number[]) : null;
}

function parseXp(
  setSize: LocatedMethod | null,
  baseReward: LocatedMethod | null,
  spawn: SpawnSizes,
): XpDropValue[] | null {
  const assigned = parseXpAssignment(setSize, spawn.sizes);
  if (assigned) return assigned;

  const reward = baseReward?.method.childForFieldName("body")?.descendantsOfType("return_statement")[0]
    ?.namedChildren[0];
  if (!reward) return null;

  const expression = unwrapExpression(reward);
  const values = spawn.sizes.map(size => {
    const branch =
      expression.type === "ternary_expression" && expression.childForFieldName("condition")?.text.includes("isBaby")
        ? (spawn.babySizes.get(size) ?? false)
          ? expression.childForFieldName("consequence")
          : expression.childForFieldName("alternative")
        : expression;
    return branch ? evaluateXp(branch) : null;
  });
  return values.every(value => value !== null) && isVariable(values) ? (values as XpDropValue[]) : null;
}

function parseXpAssignment(method: LocatedMethod | null, sizes: number[]): XpDropValue[] | null {
  const body = method?.method.childForFieldName("body");
  if (!body) return null;

  const assignment = body
    .descendantsOfType("assignment_expression")
    .find(candidate => candidate.childForFieldName("left")?.text === "this.xpReward");
  const value = assignment?.childForFieldName("right");
  if (!value) return null;

  return evaluateForSizes(method!, sizes, value);
}

function evaluateXp(node: Parser.SyntaxNode): XpDropValue | null {
  const expression = unwrapExpression(node);
  const value = evaluateIntExpression(expression);
  if (value !== null) return value;

  const binary = expression.type === "binary_expression" ? expression : null;
  if (binary && binary.child(1)?.text === "+") {
    const left = evaluateIntExpression(binary.childForFieldName("left"));
    const bound = randomBound(binary.childForFieldName("right"));
    if (left !== null && bound !== null) return rangeSet([left, left + bound - 1]);
  }

  const bound = randomBound(expression);
  return bound !== null ? rangeSet([0, bound - 1]) : null;
}

function randomBound(node: Parser.SyntaxNode | null): number | null {
  if (node?.type !== "method_invocation" || node.childForFieldName("name")?.text !== "nextInt") return null;
  const bound = getNumberLiteral(getMethodArguments(node)[0]);
  return bound !== null && bound > 0 ? bound : null;
}

function isVariable(values: Array<XpDropValue | null>): boolean {
  return new Set(values.map(value => JSON.stringify(value))).size > 1;
}

function localVariables(body: Parser.SyntaxNode): Map<string, { value: Parser.SyntaxNode }> {
  const variables = new Map<string, { value: Parser.SyntaxNode }>();
  for (const declaration of body.descendantsOfType("local_variable_declaration")) {
    const declarator = getVariableDeclarator(declaration);
    if (declarator) variables.set(declarator.name, { value: declarator.value });
  }
  return variables;
}

/** Parameters and locals aliasing the tracked size, all bound to the current size value. */
function stateVariables(method: LocatedMethod): Map<string, number> {
  const variables = new Map(parameterNames(method.method).map(parameter => [parameter, 0]));
  const body = method.method.childForFieldName("body");
  if (body) {
    for (const [name, variable] of localVariables(body)) {
      if (!variable.value.text.includes("ID_SIZE") && !variable.value.text.includes("getSize()")) continue;
      variables.set(name, 0);
    }
  }
  return variables;
}

function possibleValues(
  node: Parser.SyntaxNode,
  locals: Map<string, { value: Parser.SyntaxNode }>,
  seen = new Set<string>(),
): number[] {
  const expression = unwrapExpression(node);
  const literal = getNumberLiteral(expression);
  if (literal !== null) return [literal];

  if (expression.type === "identifier") {
    const name = expression.text;
    const variable = locals.get(name);
    if (!variable || seen.has(name)) return [];
    return possibleValues(variable.value, locals, new Set([...seen, name]));
  }

  if (expression.type === "method_invocation" && expression.childForFieldName("name")?.text === "nextInt") {
    const bound = getNumberLiteral(getMethodArguments(expression)[0]);
    return bound !== null && bound > 0 ? Array.from({ length: bound }, (_, index) => index) : [];
  }

  if (expression.type === "binary_expression") {
    const left = expression.childForFieldName("left");
    const right = expression.childForFieldName("right");
    const operator = expression.child(1)?.text;
    if (!left || !right || !operator) return [];
    const leftValues = possibleValues(left, locals, seen);
    const rightValues = possibleValues(right, locals, seen);
    const values: number[] = [];
    for (const a of leftValues) {
      for (const b of rightValues) {
        const result = applyBinary(operator, a, b);
        if (result !== null) values.push(result);
      }
    }
    return [...new Set(values)];
  }

  return [];
}

function applyBinary(operator: string, left: number, right: number): number | null {
  switch (operator) {
    case "+":
      return left + right;
    case "-":
      return left - right;
    case "*":
      return left * right;
    case "/":
      return right === 0 ? null : Math.trunc(left / right);
    case "%":
      return right === 0 ? null : left % right;
    case "<<":
      return left << right;
    case ">>":
      return left >> right;
    case ">>>":
      return left >>> right;
    case "&":
      return left & right;
    case "|":
      return left | right;
    case "^":
      return left ^ right;
    default:
      return null;
  }
}

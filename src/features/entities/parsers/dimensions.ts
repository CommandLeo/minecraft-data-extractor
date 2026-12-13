import type Parser from "tree-sitter";

import {
  findMethodDeclaration,
  getMethodArguments,
  getNumberLiteral,
  nodeText,
  parameterNames,
  parseJavaSource,
  stringValue,
  typeBaseName,
  unwrapExpression,
} from "#core/java";
import type { Dimensions } from "#features/entities/types";

/** Reads the BABY_* EntityDimensions constant declared by an entity class. */
export function parseBabyDimensions(source: string, base: Dimensions): Dimensions | null {
  const tree = parseJavaSource(source);
  const candidates: Array<{ priority: number; node: Parser.SyntaxNode }> = [];

  for (const field of tree.rootNode.descendantsOfType("field_declaration")) {
    const type = field.childForFieldName("type");
    if (!type || typeBaseName(type) !== "EntityDimensions") continue;
    const declarator = field.namedChildren.find(child => child.type === "variable_declarator");
    const name = declarator?.childForFieldName("name")?.text;
    const value = declarator?.childForFieldName("value");
    if (!name || !value || !name.includes("BABY")) continue;

    const priority = name === "BABY_DIMENSIONS" ? 3 : name === "BABY_STANDING_DIMENSIONS" ? 2 : 1;
    candidates.push({ priority, node: value });
  }

  candidates.sort((a, b) => b.priority - a.priority);
  for (const candidate of candidates) {
    const dimensions = evaluateDimensions(candidate.node, base);
    if (dimensions) return dimensions;
  }
  return null;
}

/** Evaluates the subset of EntityDimensions expressions used for baby sizes. */
function evaluateDimensions(node: Parser.SyntaxNode | null | undefined, base: Dimensions): Dimensions | null {
  if (!node || node.type !== "method_invocation") return null;
  const name = node.childForFieldName("name")?.text;
  const object = node.childForFieldName("object");
  const args = getMethodArguments(node);

  switch (name) {
    case "scalable":
    case "fixed": {
      const width = evaluateNumber(args[0], base);
      const height = evaluateNumber(args[1], base);
      if (width === null || height === null) return null;
      return { width, height, eyeHeight: height * 0.85 };
    }
    case "getDimensions":
      return base;
    case "withEyeHeight": {
      const inner = evaluateDimensions(object, base);
      const eyeHeight = evaluateNumber(args[0], base);
      if (!inner || eyeHeight === null) return null;
      return { ...inner, eyeHeight };
    }
    case "scale": {
      const inner = evaluateDimensions(object, base);
      const widthScale = evaluateNumber(args[0], base);
      const heightScale = args[1] ? evaluateNumber(args[1], base) : widthScale;
      if (!inner || widthScale === null || heightScale === null) return null;
      return {
        width: inner.width * widthScale,
        height: inner.height * heightScale,
        eyeHeight: inner.eyeHeight * heightScale,
      };
    }
    case "withAttachments":
      return evaluateDimensions(object, base);
    default:
      return object ? evaluateDimensions(object, base) : null;
  }
}

function evaluateNumber(node: Parser.SyntaxNode | null | undefined, base: Dimensions): number | null {
  if (!node) return null;
  const literal = getNumberLiteral(node);
  if (literal !== null) return literal;

  switch (node.type) {
    case "parenthesized_expression":
      return evaluateNumber(node.namedChildren[0], base);
    case "cast_expression":
      return evaluateNumber(node.childForFieldName("value"), base);
    case "unary_expression": {
      const operand = evaluateNumber(node.child(1), base);
      if (operand === null) return null;
      return node.child(0)?.text === "-" ? -operand : operand;
    }
    case "binary_expression": {
      const left = evaluateNumber(node.childForFieldName("left"), base);
      const right = evaluateNumber(node.childForFieldName("right"), base);
      if (left === null || right === null) return null;
      switch (node.child(1)?.text) {
        case "+":
          return left + right;
        case "-":
          return left - right;
        case "*":
          return left * right;
        case "/":
          return left / right;
        default:
          return null;
      }
    }
    case "method_invocation": {
      const name = node.childForFieldName("name")?.text;
      if (name === "getWidth") return base.width;
      if (name === "getHeight") return base.height;
      return null;
    }
    default:
      return null;
  }
}

/** Default baby scale used by LivingEntity#getDefaultDimensions. */
export function defaultBabyDimensions(base: Dimensions): Dimensions {
  return { width: base.width * 0.5, height: base.height * 0.5, eyeHeight: base.eyeHeight * 0.5 };
}

export interface DimensionVariant {
  /** Condition key derived from the data getter, for example `puffState`. */
  condition: string;
  values: Array<{ key: string; scale: number }>;
}

/**
 * Reads a `getDefaultDimensions` override that scales the registered dimensions by a
 * data value: an enum-backed getter such as `getVariant().boundingBoxScale` or a
 * switch on a state getter such as `getScale(getPuffState())`.
 */
export function parseDimensionVariants(source: string): DimensionVariant | null {
  const tree = parseJavaSource(source);
  const body = findMethodDeclaration(tree, "getDefaultDimensions")?.childForFieldName("body");
  if (!body) return null;

  for (const call of body.descendantsOfType("method_invocation")) {
    if (call.childForFieldName("name")?.text !== "scale") continue;
    const args = getMethodArguments(call);
    if (args.length !== 1) continue;
    const variant = resolveScaleArgument(tree, args[0]!);
    if (variant) return variant;
  }
  return null;
}

function resolveScaleArgument(tree: Parser.Tree, node: Parser.SyntaxNode): DimensionVariant | null {
  const expression = unwrapExpression(node);
  if (expression.type !== "method_invocation") return null;
  const methodName = expression.childForFieldName("name")?.text;
  const method = methodName ? findMethodDeclaration(tree, methodName) : null;
  if (!method) return null;

  const parameters = method.childForFieldName("parameters");
  const parameterCount = parameters?.namedChildren.length ?? 0;
  const args = getMethodArguments(expression);
  if (parameterCount === 0) return resolveEnumScale(tree, method);
  if (parameterCount === 1 && args.length === 1) return resolveSwitchScale(tree, method, args[0]!);
  return null;
}

function resolveEnumScale(tree: Parser.Tree, method: Parser.SyntaxNode): DimensionVariant | null {
  const expression = returnExpression(method);
  const fieldAccess = expression ? unwrapExpression(expression) : null;
  if (fieldAccess?.type !== "field_access") return null;

  const field = fieldAccess.childForFieldName("field")?.text;
  const object = fieldAccess.childForFieldName("object");
  if (!field || !object) return null;

  const getter = unwrapExpression(object);
  if (getter.type !== "method_invocation") return null;
  const getterName = getter.childForFieldName("name")?.text;
  const getterDeclaration = getterName ? findMethodDeclaration(tree, getterName) : null;
  const returnType = getterDeclaration?.childForFieldName("type");
  const enumName = returnType ? typeBaseName(returnType) : null;
  if (!getterName || !enumName) return null;

  const enumDeclaration = tree.rootNode
    .descendantsOfType("enum_declaration")
    .find(declaration => declaration.childForFieldName("name")?.text === enumName);
  const constructor = enumDeclaration?.descendantsOfType("constructor_declaration")[0];
  if (!constructor) return null;

  const fieldIndex = constructorParameterIndex(constructor, field);
  if (fieldIndex === null) return null;

  const values: Array<{ key: string; scale: number }> = [];
  for (const constant of enumDeclaration.descendantsOfType("enum_constant")) {
    const args = getMethodArguments(constant);
    const scale = getNumberLiteral(args[fieldIndex]);
    const key = stringValue(args[0]) ?? constant.childForFieldName("name")?.text.toLowerCase();
    if (scale === null || !key) continue;
    values.push({ key, scale });
  }

  return values.length > 0 ? { condition: propertyName(getterName), values } : null;
}

function resolveSwitchScale(
  tree: Parser.Tree,
  method: Parser.SyntaxNode,
  argument: Parser.SyntaxNode,
): DimensionVariant | null {
  const expression = returnExpression(method);
  const switchExpression = expression ? unwrapExpression(expression) : null;
  if (switchExpression?.type !== "switch_expression") return null;

  const accessor = accessorName(argument);
  if (!accessor) return null;

  const cases = new Map<number, number>();
  let fallback: number | null = null;
  const body = switchExpression.childForFieldName("body");
  for (const rule of body?.namedChildren ?? []) {
    if (rule.type !== "switch_rule") continue;
    const label = rule.namedChildren.find(child => child.type === "switch_label");
    const value = rule.namedChildren.length > 1 ? switchRuleValue(rule) : null;
    if (!label || value === null) return null;
    if (nodeText(label).trim() === "default") {
      fallback = value;
      continue;
    }
    for (const literal of label.descendantsOfType("decimal_integer_literal")) {
      const state = getNumberLiteral(literal);
      if (state !== null) cases.set(state, value);
    }
  }
  if (cases.size === 0) return null;

  const states = new Set(cases.keys());
  for (const state of setterValues(tree, accessor)) states.add(state);
  if (fallback === null) {
    for (const state of states) if (!cases.has(state)) states.delete(state);
  }

  const values = [...states]
    .toSorted((a, b) => a - b)
    .map(state => ({ key: String(state), scale: cases.get(state) ?? fallback! }));
  return values.length > 0 ? { condition: propertyName(accessor), values } : null;
}

function returnExpression(method: Parser.SyntaxNode): Parser.SyntaxNode | null {
  const returnStatement = method.childForFieldName("body")?.descendantsOfType("return_statement")[0];
  return returnStatement?.namedChildren[0] ?? null;
}

function constructorParameterIndex(constructor: Parser.SyntaxNode, field: string): number | null {
  const parameters = parameterNames(constructor);
  const direct = parameters.indexOf(field);
  if (direct >= 0) return direct;

  for (const assignment of constructor.childForFieldName("body")?.descendantsOfType("assignment_expression") ?? []) {
    const left = assignment.childForFieldName("left");
    const right = assignment.childForFieldName("right");
    if (left?.childForFieldName("field")?.text !== field || right?.type !== "identifier") continue;
    const index = parameters.indexOf(right.text);
    if (index >= 0) return index;
  }
  return null;
}

function switchRuleValue(rule: Parser.SyntaxNode): number | null {
  for (const statement of rule.namedChildren.slice(1)) {
    const value =
      statement.type === "expression_statement"
        ? statement.namedChildren[0]
        : statement.descendantsOfType("return_statement")[0]?.namedChildren[0];
    const literal = value ? getNumberLiteral(unwrapExpression(value)) : null;
    if (literal !== null) return literal;
  }
  return null;
}

/** Integer states written through the accessor's setter, for example `setPuffState(2)`. */
function setterValues(tree: Parser.Tree, accessor: string): number[] {
  if (!accessor.startsWith("get")) return [];
  const setter = `set${accessor.slice(3)}`;
  const values: number[] = [];
  for (const call of tree.rootNode.descendantsOfType("method_invocation")) {
    if (call.childForFieldName("name")?.text !== setter) continue;
    const value = getNumberLiteral(getMethodArguments(call)[0]);
    if (value !== null) values.push(value);
  }
  return values;
}

function accessorName(node: Parser.SyntaxNode): string | null {
  const expression = unwrapExpression(node);
  if (expression.type === "method_invocation" || expression.type === "field_access") {
    return expression.childForFieldName("name")?.text ?? expression.childForFieldName("field")?.text ?? null;
  }
  return null;
}

function propertyName(accessor: string): string {
  const name = accessor.startsWith("get")
    ? accessor.slice(3)
    : accessor.startsWith("is")
      ? accessor.slice(2)
      : accessor;
  return name ? name[0]!.toLowerCase() + name.slice(1) : accessor;
}

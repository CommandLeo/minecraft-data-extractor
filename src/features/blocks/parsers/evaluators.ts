import type Parser from "tree-sitter";

import {
  findMethodDeclaration,
  getBinaryOperands,
  getInnerExpression,
  getMethodArguments,
  getNumberLiteral,
  parseJavaSource,
  unwrapExpression,
} from "#core/java";
import type { ConstantResolver } from "#features/blocks/parsers/constants";
import { buildConditionalMap } from "#features/blocks/shapes/conditions";
import type { ClassSources, StateProperty, StateSchema } from "#features/blocks/shapes/state";
import type { ConditionalNumber, LightEmissionValue } from "#types/block";

export interface LightContext {
  blocksTree?: Parser.Tree;
  constants: ConstantResolver;
  sources: ClassSources;
  schema?: StateSchema;
  /** Internal name of the class whose method is being evaluated, for unqualified helper calls. */
  scope?: string;
}

interface ResolvedLight {
  node: Parser.SyntaxNode;
  bindings: Map<string, Parser.SyntaxNode>;
}

interface Entry {
  values: Map<string, string>;
  value: number;
}

/** Evaluates boolean operators; `leaf` resolves `getValue` calls and method invocations. */
export function evaluateBooleanExpression(
  node: Parser.SyntaxNode,
  leaf: (node: Parser.SyntaxNode) => boolean | null,
): boolean | null {
  if (node.type === "true") return true;
  if (node.type === "false") return false;
  if (node.type === "parenthesized_expression") {
    const inner = node.namedChildren[0];
    return inner ? evaluateBooleanExpression(inner, leaf) : null;
  }
  if (node.type === "cast_expression") {
    const inner = getInnerExpression(node);
    return inner ? evaluateBooleanExpression(inner, leaf) : null;
  }
  if (node.type === "unary_expression") {
    const inner = getInnerExpression(node);
    const value = inner ? evaluateBooleanExpression(inner, leaf) : null;
    return value === null ? null : !value;
  }
  if (node.type === "ternary_expression") {
    const condition = node.childForFieldName("condition");
    const consequence = node.childForFieldName("consequence");
    const alternative = node.childForFieldName("alternative");
    const test = condition ? evaluateBooleanExpression(condition, leaf) : null;
    if (test === null || !consequence || !alternative) return null;
    return evaluateBooleanExpression(test ? consequence : alternative, leaf);
  }
  const binary = getBinaryOperands(node);
  if (!binary) return leaf(node);
  if (binary.operator === "&&" || binary.operator === "||") {
    const a = evaluateBooleanExpression(binary.left, leaf);
    if (binary.operator === "&&" && a === false) return false;
    if (binary.operator === "||" && a === true) return true;
    const b = evaluateBooleanExpression(binary.right, leaf);
    return a === null || b === null ? null : binary.operator === "&&" ? a && b : a || b;
  }
  if (binary.operator === "==" || binary.operator === "!=") {
    const a = evaluateBooleanExpression(binary.left, leaf);
    const b = evaluateBooleanExpression(binary.right, leaf);
    if (a === null || b === null) return null;
    return binary.operator === "==" ? a === b : a !== b;
  }
  return null;
}

export function evaluateLight(
  node: Parser.SyntaxNode | null | undefined,
  context: LightContext,
): LightEmissionValue | null {
  if (!node) return null;
  const resolved = resolveLight(node, context, new Map());
  if (!resolved) return maxLiteral(node);

  const properties = referencedProperties(resolved.node, context, resolved.bindings);
  if (properties.length === 0) {
    return evaluateNode(resolved.node, context, new Map(), resolved.bindings) ?? maxLiteral(node);
  }

  const { entries } = enumerateLightEntries(properties, values =>
    evaluateNode(resolved.node, context, values, resolved.bindings),
  );
  if (entries.length === 0) return maxLiteral(node);
  const order = new Map(properties.map((property, index) => [property.name, index]));
  return buildConditionalMap(entries, { order: name => order.get(name) ?? 1000 }) as LightEmissionValue;
}

/** Strict variant of {@link evaluateLight} for integer outputs: returns null instead of a guess. */
export function evaluateConditionalNumber(
  node: Parser.SyntaxNode | null | undefined,
  context: LightContext,
): ConditionalNumber | null {
  if (!node) return null;
  const resolved = resolveLight(node, context, new Map());
  if (!resolved) return null;

  const properties = referencedProperties(resolved.node, context, resolved.bindings);
  if (properties.length === 0) {
    return evaluateNode(resolved.node, context, new Map(), resolved.bindings, true);
  }

  const { entries, failed } = enumerateLightEntries(properties, values =>
    evaluateNode(resolved.node, context, values, resolved.bindings, true),
  );
  if (failed || entries.length === 0) return null;
  const order = new Map(properties.map((property, index) => [property.name, index]));
  return buildConditionalMap(entries, { order: name => order.get(name) ?? 1000 });
}

function enumerateLightEntries(
  properties: StateProperty[],
  evaluate: (values: Map<string, string>) => number | null,
): { entries: Entry[]; failed: boolean } {
  const entries: Entry[] = [];
  let failed = false;
  const walk = (index: number, values: Map<string, string>) => {
    if (index >= properties.length) {
      const value = evaluate(values);
      if (value === null) failed = true;
      else entries.push({ values: new Map(values), value });
      return;
    }
    const property = properties[index]!;
    for (const item of property.values) {
      values.set(property.name, item);
      walk(index + 1, values);
    }
  };
  walk(0, new Map());
  return { entries, failed };
}

function resolveLight(
  node: Parser.SyntaxNode,
  context: LightContext,
  bindings: Map<string, Parser.SyntaxNode>,
  seen = new Set<string>(),
): ResolvedLight | null {
  if (node.type === "parenthesized_expression") {
    const inner = node.namedChildren[0];
    return inner ? resolveLight(inner, context, bindings, seen) : null;
  }

  if (node.type === "identifier" && bindings.has(node.text)) {
    const bound = bindings.get(node.text)!;
    return resolveLight(bound, context, bindings, seen);
  }

  if (node.type === "field_access") {
    const object = node.childForFieldName("object")?.text;
    const field = node.childForFieldName("field")?.text;
    if (object && field) {
      const key = `${object}.${field}`;
      if (!seen.has(key)) {
        seen.add(key);
        const initializer = context.constants.fieldNode(object, field);
        if (initializer) {
          const scope = context.sources.internalName(object) ?? context.scope;
          return resolveLight(initializer, scope ? { ...context, scope } : context, bindings, seen);
        }
      }
    }
    return { node, bindings };
  }

  if (node.type === "method_invocation") {
    const resolved = resolveMethod(node, context, bindings);
    if (resolved) return resolved;
  }

  return { node, bindings };
}

function resolveMethod(
  node: Parser.SyntaxNode,
  context: LightContext,
  bindings: Map<string, Parser.SyntaxNode>,
): ResolvedLight | null {
  const name = node.childForFieldName("name")?.text;
  if (!name) return null;
  const object = node.childForFieldName("object")?.text;

  let method: Parser.SyntaxNode | null = null;
  if (object) {
    const internal = context.sources.internalName(object);
    const source = internal ? context.sources.source(internal) : undefined;
    if (source) method = findMethodDeclaration(parseJavaSource(source), name);
  }
  if (!method && context.scope) {
    const source = context.sources.source(context.scope);
    if (source) method = findMethodDeclaration(parseJavaSource(source), name);
  }
  if (!method) method = findMethodDeclaration(context.blocksTree, name);
  if (!method) return null;

  const parameters =
    method.childForFieldName("parameters")?.namedChildren.map(p => p.childForFieldName("name")?.text ?? "") ?? [];
  const next = new Map(bindings);
  getMethodArguments(node).forEach((arg, index) => {
    const parameter = parameters[index];
    if (parameter && !(arg.type === "identifier" && arg.text === parameter)) next.set(parameter, arg);
  });
  const returned = method.childForFieldName("body")?.descendantsOfType("return_statement")[0]?.namedChildren[0];
  return returned ? resolveLight(returned, context, next) : null;
}

function evaluateNode(
  node: Parser.SyntaxNode,
  context: LightContext,
  values: Map<string, string>,
  bindings: Map<string, Parser.SyntaxNode>,
  strict = false,
): number | null {
  const body = node.type === "lambda_expression" ? (node.childForFieldName("body") ?? node.namedChildren[1]) : node;
  if (!body) return null;
  if (body.type === "ternary_expression") {
    const condition = body.childForFieldName("condition");
    const consequence = body.childForFieldName("consequence");
    const alternative = body.childForFieldName("alternative");
    const test = condition ? evaluateBoolean(condition, context, values, bindings) : null;
    if (test === null || !consequence || !alternative) return null;
    const chosen = test ? consequence : alternative;
    const value = evaluateNode(chosen, context, values, bindings, strict);
    if (value !== null) return value;
    if (strict) return null;
    const fallback = chosen.type === "identifier" ? (bindings.get(chosen.text) ?? chosen) : chosen;
    return maxLiteral(fallback);
  }
  return evaluateNumber(body, context, values, bindings, strict);
}

function evaluateNumber(
  node: Parser.SyntaxNode,
  context: LightContext,
  values: Map<string, string>,
  bindings: Map<string, Parser.SyntaxNode>,
  strict = false,
): number | null {
  if (node.type === "parenthesized_expression") {
    const inner = node.namedChildren[0];
    return inner ? evaluateNumber(inner, context, values, bindings, strict) : null;
  }
  const literal = getNumberLiteral(node);
  if (literal !== null) return literal;

  if (node.type === "identifier") {
    const bound = bindings.get(node.text);
    if (bound) return evaluateNumber(bound, context, values, bindings, strict);
    return null;
  }

  if (node.type === "field_access") {
    const object = node.childForFieldName("object")?.text;
    const field = node.childForFieldName("field")?.text;
    const constant = object && field ? context.constants.resolveField(object, field) : null;
    return constant !== null && /^-?\d+(\.\d+)?$/.test(constant) ? Number(constant) : null;
  }

  if (node.type === "cast_expression") {
    const inner = getInnerExpression(node);
    return inner ? evaluateNumber(inner, context, values, bindings, strict) : null;
  }

  if (node.type === "method_invocation") {
    const name = node.childForFieldName("name")?.text;
    const object = node.childForFieldName("object")?.text;
    if (name === "getValue") {
      const property = propertyFor(node, context.schema);
      const value = property ? values.get(property.name) : undefined;
      return value !== undefined && /^-?\d+$/.test(value) ? Number(value) : null;
    }
    if (name === "floor" && object === "Mth") {
      const arg = getMethodArguments(node)[0];
      const value = arg ? evaluateNumber(arg, context, values, bindings, strict) : null;
      return value === null ? null : Math.floor(value);
    }
    if (name === "ordinal") {
      const receiver = node.childForFieldName("object");
      const inner = receiver ? unwrapExpression(receiver) : null;
      if (inner?.type !== "method_invocation" || inner.childForFieldName("name")?.text !== "getValue") return null;
      const property = propertyFor(inner, context.schema);
      const value = property ? values.get(property.name) : undefined;
      if (!property || value === undefined) return null;
      const index = (property.ordinalValues ?? property.values).indexOf(value);
      return index >= 0 ? index : null;
    }
    const resolved = resolveMethod(node, context, bindings);
    return resolved ? evaluateNode(resolved.node, context, values, resolved.bindings, strict) : null;
  }

  const binary = getBinaryOperands(node);
  if (binary) {
    const a = evaluateNumber(binary.left, context, values, bindings, strict);
    const b = evaluateNumber(binary.right, context, values, bindings, strict);
    if (a === null || b === null) return null;
    if (binary.operator === "*") return a * b;
    if (binary.operator === "+") return a + b;
    if (binary.operator === "-") return a - b;
    if (binary.operator === "/") return b === 0 ? null : a / b;
  }

  return null;
}

function evaluateBoolean(
  node: Parser.SyntaxNode,
  context: LightContext,
  values: Map<string, string>,
  bindings: Map<string, Parser.SyntaxNode>,
): boolean | null {
  return evaluateBooleanExpression(node, leaf => {
    if (leaf.type !== "method_invocation") return null;
    if (leaf.childForFieldName("name")?.text === "getValue") {
      const property = propertyFor(leaf, context.schema);
      const value = property ? values.get(property.name) : undefined;
      return value === undefined ? null : value === "true";
    }
    const resolved = resolveMethod(leaf, context, bindings);
    return resolved ? evaluateBoolean(resolved.node, context, values, resolved.bindings) : null;
  });
}

function referencedProperties(
  node: Parser.SyntaxNode,
  context: LightContext,
  bindings: Map<string, Parser.SyntaxNode>,
): StateProperty[] {
  const properties = new Map<string, StateProperty>();
  const seen = new Set<Parser.SyntaxNode>();
  const walk = (current: Parser.SyntaxNode, activeBindings: Map<string, Parser.SyntaxNode>) => {
    if (seen.has(current)) return;
    seen.add(current);

    if (current.type === "identifier") {
      const bound = activeBindings.get(current.text);
      if (bound && bound !== current) walk(bound, activeBindings);
      return;
    }
    if (current.type === "field_access") {
      const object = current.childForFieldName("object")?.text;
      const field = current.childForFieldName("field")?.text;
      const initializer = object && field ? context.constants.fieldNode(object, field) : null;
      if (initializer) walk(initializer, activeBindings);
      return;
    }
    if (current.type === "method_invocation") {
      if (current.childForFieldName("name")?.text === "getValue") {
        const property = propertyFor(current, context.schema);
        if (property) properties.set(property.name, property);
        return;
      }
      const resolved = resolveMethod(current, context, activeBindings);
      if (resolved) walk(resolved.node, resolved.bindings);
    }
    for (const child of current.namedChildren) walk(child, activeBindings);
  };
  walk(node, bindings);
  return [...properties.values()].toSorted((a, b) => Number(a.kind !== "boolean") - Number(b.kind !== "boolean"));
}

function propertyFor(invocation: Parser.SyntaxNode, schema: StateSchema | undefined): StateProperty | null {
  const arg = invocation.childForFieldName("arguments")?.namedChildren[0];
  const field = arg?.childForFieldName("field")?.text ?? (arg?.type === "identifier" ? arg.text : undefined);
  if (!field) return null;
  const property =
    schema?.byField.get(field) ?? schema?.properties.find(candidate => candidate.name === field.toLowerCase());
  return property ?? { name: field.toLowerCase(), kind: "boolean", values: ["false", "true"] };
}

function maxLiteral(node: Parser.SyntaxNode | null | undefined): number {
  if (!node) return 0;
  let max = 0;
  for (const literal of node.descendantsOfType("decimal_integer_literal")) {
    const value = getNumberLiteral(literal);
    if (value !== null && value > max && value <= 15) max = value;
  }
  const direct = getNumberLiteral(node);
  if (direct !== null && direct >= 0 && direct <= 15) return direct;
  return max;
}

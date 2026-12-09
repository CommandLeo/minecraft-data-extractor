import type Parser from "tree-sitter";

import {
  fieldName,
  findMethodDeclaration,
  getFieldAccess,
  getMethodArguments,
  getNumberLiteral,
  getVariableDeclarator,
  parameterNames,
  parseJavaSource,
  typeBaseName,
  unwrapExpression,
} from "#core/java";
import { parseStateCondition, type StateCondition } from "#features/blocks/parsers/state-conditions";
import type { ClassSources, StateSchema } from "#features/blocks/shapes/state";

export interface DamageCall {
  type: string;
  /** Null when the amount is a field or constructor argument. */
  amount: number | null;
  /** Field carrying the amount, such as `fireDamage`. */
  amountField: string | null;
  node: Parser.SyntaxNode;
}

interface DamageMethodReference {
  className: string;
  methodName: string;
}

/** Reads the first hurt/hurtServer call in entityInside or stepOn. */
export function parseDamageCall(
  source: string | undefined,
  methodNames: readonly string[] = ["entityInside", "stepOn"],
): DamageCall | null {
  if (!source) return null;
  const tree = parseJavaSource(source);
  for (const methodName of methodNames) {
    const body = findMethodDeclaration(tree, methodName)?.childForFieldName("body");
    if (!body) continue;
    const call = findDamageCall(body);
    if (call) return call;
  }
  return null;
}

/** Reads the damage calls of every method in a class. */
export function parseDamageCalls(source: string): Map<string, DamageCall> {
  const calls = new Map<string, DamageCall>();
  const tree = parseJavaSource(source);
  for (const method of tree.rootNode.descendantsOfType("method_declaration")) {
    const name = method.childForFieldName("name")?.text;
    const body = method.childForFieldName("body");
    if (!name || !body) continue;
    const call = findDamageCall(body);
    if (call) calls.set(name, call);
  }
  return calls;
}

function findDamageCall(body: Parser.SyntaxNode): DamageCall | null {
  for (const call of body.descendantsOfType("method_invocation")) {
    const name = call.childForFieldName("name")?.text;
    if (name !== "hurt" && name !== "hurtServer") continue;
    const args = getMethodArguments(call);
    for (const arg of args) {
      if (arg.type !== "method_invocation") continue;
      const object = arg.childForFieldName("object");
      if (object?.type !== "method_invocation" || object.childForFieldName("name")?.text !== "damageSources") {
        continue;
      }
      const damageName = arg.childForFieldName("name")?.text;
      if (!damageName) continue;
      const amountNode = args[args.length - 1];
      return {
        type: damageTypeName(damageName),
        amount: getNumberLiteral(amountNode),
        amountField: amountFieldName(amountNode),
        node: call,
      };
    }
  }
  return null;
}

function amountFieldName(node: Parser.SyntaxNode | undefined): string | null {
  if (!node) return null;
  const unwrapped = unwrapExpression(node);
  const access = getFieldAccess(unwrapped);
  if (access) return access.field || null;
  return unwrapped.type === "identifier" ? unwrapped.text : null;
}

/** Reads a method reference inside entityInside/stepOn, such as `Entity::lavaHurt`. */
export function parseDamageMethodReference(source: string): DamageMethodReference | null {
  const tree = parseJavaSource(source);
  for (const methodName of ["entityInside", "stepOn"]) {
    const body = findMethodDeclaration(tree, methodName)?.childForFieldName("body");
    const reference = body?.descendantsOfType("method_reference")[0];
    if (!reference) continue;
    const separator = reference.text.indexOf("::");
    if (separator < 0) continue;
    const className = reference.text.slice(0, separator);
    const referencedMethod = reference.text.slice(separator + 2);
    if (className && referencedMethod) return { className, methodName: referencedMethod };
  }
  return null;
}

/** Finds the state condition that guards a damage call, if there is one. */
export function parseDamageCondition(node: Parser.SyntaxNode, schema: StateSchema): StateCondition | null {
  let current: Parser.SyntaxNode | null = node.parent;
  while (current && current.type !== "method_declaration") {
    if (current.type === "if_statement") {
      const condition = conditionFrom(current.childForFieldName("condition"), schema);
      if (condition) return condition;
    }
    current = current.parent;
  }
  return null;
}

function conditionFrom(node: Parser.SyntaxNode | null | undefined, schema: StateSchema): StateCondition | null {
  if (!node) return null;
  const direct = parseStateCondition(node, schema);
  if (direct) return direct;
  const unwrapped = unwrapExpression(node);
  if (unwrapped.type === "binary_expression" && unwrapped.child(1)?.text === "&&") {
    return (
      conditionFrom(unwrapped.childForFieldName("left"), schema) ??
      conditionFrom(unwrapped.childForFieldName("right"), schema)
    );
  }
  return null;
}

/**
 * Resolves a constructor-supplied damage amount for a concrete block field.
 * For example, BaseFireBlock.fireDamage is 1 for FireBlock and 2 for SoulFireBlock.
 */
export function resolveFieldAmount(
  className: string,
  targetField: string,
  blockFieldName: string,
  blocksSource: string | undefined,
  sources: ClassSources,
): number | null {
  const internal = sources.internalName(className);
  if (!internal) return null;
  let current: string | null = internal;
  while (current) {
    const source = sources.source(current);
    if (source) {
      const value = fieldValue(source, targetField);
      if (value?.kind === "literal") return value.value;
      if (value?.kind === "parameter") {
        return resolveParameter(current, internal, value.index, className, blockFieldName, blocksSource, sources);
      }
    }
    current = sources.header(current)?.superClass ?? null;
  }
  return null;
}

type FieldValue = { kind: "literal"; value: number } | { kind: "parameter"; index: number };

function fieldValue(source: string, targetField: string): FieldValue | null {
  const tree = parseJavaSource(source);
  for (const field of tree.rootNode.descendantsOfType("field_declaration")) {
    const declarator = getVariableDeclarator(field);
    if (declarator?.name !== targetField) continue;
    const literal = getNumberLiteral(declarator.value);
    if (literal !== null) return { kind: "literal", value: literal };
    break;
  }
  for (const assignment of tree.rootNode.descendantsOfType("assignment_expression")) {
    const left = assignment.childForFieldName("left");
    if (!left || fieldName(left) !== targetField) continue;
    const right = assignment.childForFieldName("right");
    if (!right) continue;
    const literal = getNumberLiteral(right);
    if (literal !== null) return { kind: "literal", value: literal };
    if (right.type !== "identifier") continue;
    const constructor = enclosingConstructor(assignment);
    if (!constructor) continue;
    const index = parameterNames(constructor).indexOf(right.text);
    if (index >= 0) return { kind: "parameter", index };
  }
  return null;
}

function resolveParameter(
  declaringClass: string,
  concreteClass: string,
  index: number,
  className: string,
  blockFieldName: string,
  blocksSource: string | undefined,
  sources: ClassSources,
): number | null {
  if (declaringClass === concreteClass) {
    return blocksArgument(blocksSource, blockFieldName, className, index);
  }
  const source = sources.source(concreteClass);
  if (!source) return null;
  const superArg = superArgument(source, index);
  if (!superArg) return null;
  if (superArg.kind === "literal") return superArg.value;
  return blocksArgument(blocksSource, blockFieldName, className, superArg.index);
}

function superArgument(source: string, index: number): FieldValue | null {
  const tree = parseJavaSource(source);
  for (const constructor of tree.rootNode.descendantsOfType("constructor_declaration")) {
    const call = constructor.descendantsOfType("explicit_constructor_invocation")[0];
    const args = call?.childForFieldName("arguments")?.namedChildren ?? [];
    const arg = args[index];
    if (!arg) continue;
    const literal = getNumberLiteral(arg);
    if (literal !== null) return { kind: "literal", value: literal };
    if (arg.type !== "identifier") continue;
    const parameter = parameterNames(constructor).indexOf(arg.text);
    if (parameter >= 0) return { kind: "parameter", index: parameter };
  }
  return null;
}

function blocksArgument(
  blocksSource: string | undefined,
  blockFieldName: string,
  className: string,
  index: number,
): number | null {
  if (!blocksSource) return null;
  const tree = parseJavaSource(blocksSource);
  for (const field of tree.rootNode.descendantsOfType("field_declaration")) {
    const declarator = getVariableDeclarator(field);
    if (declarator?.name !== blockFieldName) continue;
    const creation = findCreation(declarator.value, className);
    if (!creation) return null;
    return getNumberLiteral(getMethodArguments(creation)[index]);
  }
  return null;
}

function enclosingConstructor(node: Parser.SyntaxNode): Parser.SyntaxNode | null {
  let current = node.parent;
  while (current) {
    if (current.type === "constructor_declaration") return current;
    current = current.parent;
  }
  return null;
}

function findCreation(node: Parser.SyntaxNode, typeName: string): Parser.SyntaxNode | null {
  return (
    node.descendantsOfType("object_creation_expression").find(candidate => {
      const type = candidate.childForFieldName("type");
      return type !== null && typeBaseName(type) === typeName;
    }) ?? null
  );
}

export function damageTypeName(name: string): string {
  return name.replace(/([a-z0-9])([A-Z])/g, "$1_$2").toLowerCase();
}

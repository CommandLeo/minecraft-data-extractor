import type Parser from "tree-sitter";

import { getMethodArguments, getNumberLiteral, parseJavaSource, typeBaseName } from "#core/java";
import type { NumberRange } from "#types/block";

/** Reads the experience range from a `new DropExperienceBlock(range, properties)` field. */
export function parseExperienceDrop(
  field: Parser.SyntaxNode,
  isDropExperienceBlock: (typeName: string) => boolean = typeName => typeName === "DropExperienceBlock",
): number | NumberRange | null {
  for (const creation of field.descendantsOfType("object_creation_expression")) {
    const type = creation.childForFieldName("type");
    if (!type || !isDropExperienceBlock(typeBaseName(type))) continue;
    return rangeFromProvider(getMethodArguments(creation)[0]);
  }
  return null;
}

/** Reads XP supplied by the block class: a DropExperienceBlock constructor or a spawnAfterBreak override. */
export function parseExperienceClass(source: string): number | NumberRange | null {
  const tree = parseJavaSource(source);
  const declarations = new Map<string, Parser.SyntaxNode>();
  for (const declarator of tree.rootNode.descendantsOfType("variable_declarator")) {
    const name = declarator.childForFieldName("name")?.text;
    const value = declarator.childForFieldName("value");
    if (name && value) declarations.set(name, value);
  }

  const spawnAfterBreak = tree.rootNode
    .descendantsOfType("method_declaration")
    .find(method => method.childForFieldName("name")?.text === "spawnAfterBreak");
  const body = spawnAfterBreak?.childForFieldName("body");
  if (body) {
    for (const call of body.descendantsOfType("method_invocation")) {
      const name = call.childForFieldName("name")?.text;
      const args = getMethodArguments(call);
      const range =
        name === "tryDropExperience"
          ? rangeFromExpression(args[3], declarations)
          : name === "popExperience"
            ? rangeFromExpression(args[2], declarations)
            : null;
      if (range !== null) return range;
    }
  }

  if (extendsDropExperienceBlock(tree)) {
    for (const constructor of tree.rootNode.descendantsOfType("constructor_declaration")) {
      const constructorBody = constructor.childForFieldName("body");
      const invocation = constructorBody?.descendantsOfType("explicit_constructor_invocation")[0];
      const range = rangeFromExpression(invocation?.childForFieldName("arguments")?.namedChildren[0], declarations);
      if (range !== null) return range;
    }
  }
  return null;
}

function extendsDropExperienceBlock(tree: Parser.Tree): boolean {
  const declaration = tree.rootNode.descendantsOfType("class_declaration")[0];
  return declaration?.childForFieldName("superclass")?.text.includes("DropExperienceBlock") ?? false;
}
/** Sums integer literals, field/local values and `random.nextInt(n)` terms. */
function rangeFromExpression(
  node: Parser.SyntaxNode | null | undefined,
  declarations: ReadonlyMap<string, Parser.SyntaxNode>,
): number | NumberRange | null {
  if (!node) return null;
  if (node.type === "field_access") {
    const field = node.childForFieldName("field")?.text;
    const value = field ? declarations.get(field) : undefined;
    return value ? rangeFromExpression(value, declarations) : null;
  }
  if (node.type === "identifier") {
    const value = declarations.get(node.text);
    return value ? rangeFromExpression(value, declarations) : null;
  }

  const provider = rangeFromProvider(node);
  if (provider !== null) return provider;
  const literal = getNumberLiteral(node);
  if (literal !== null) return literal;
  if (node.type === "parenthesized_expression") return rangeFromExpression(node.namedChildren[0], declarations);
  if (node.type === "cast_expression") return rangeFromExpression(node.childForFieldName("value"), declarations);

  if (node.type === "binary_expression" && node.child(1)?.text === "+") {
    const left = rangeFromExpression(node.childForFieldName("left"), declarations);
    const right = rangeFromExpression(node.childForFieldName("right"), declarations);
    return left !== null && right !== null ? addRanges(left, right) : null;
  }

  if (node.type === "method_invocation" && node.childForFieldName("name")?.text === "nextInt") {
    const max = getNumberLiteral(getMethodArguments(node)[0]);
    if (max === null) return null;
    return max <= 1 ? 0 : [0, max - 1];
  }
  return null;
}

function addRanges(left: number | NumberRange, right: number | NumberRange): number | NumberRange {
  const [leftMin, leftMax] = typeof left === "number" ? [left, left] : left;
  const [rightMin, rightMax] = typeof right === "number" ? [right, right] : right;
  const min = leftMin + rightMin;
  const max = leftMax + rightMax;
  return min === max ? min : [min, max];
}

function rangeFromProvider(node: Parser.SyntaxNode | undefined): number | NumberRange | null {
  if (node?.type !== "method_invocation") return null;
  const object = node.childForFieldName("object")?.text;
  if (node.childForFieldName("name")?.text !== "of") return null;

  const args = getMethodArguments(node);
  if (object === "ConstantInt") return getNumberLiteral(args[0]);
  if (object === "UniformInt") {
    const min = getNumberLiteral(args[0]);
    const max = getNumberLiteral(args[1]);
    if (min === null || max === null) return null;
    return min === max ? min : [min, max];
  }
  return null;
}

import { describe, expect, test } from "bun:test";

import type Parser from "tree-sitter";

import { parseJavaSource } from "#core/java";
import { evaluateBooleanExpression } from "#features/blocks/parsers/evaluators";

function expression(text: string): Parser.SyntaxNode {
  const tree = parseJavaSource(`class T { static boolean f() { return ${text}; } }`);
  return tree.rootNode.descendantsOfType("return_statement")[0]!.namedChildren[0]!;
}

const leaf = (node: Parser.SyntaxNode): boolean | null => {
  if (node.text === "TRUE") return true;
  if (node.text === "FALSE") return false;
  return null;
};

describe("boolean expressions", () => {
  test("evaluates operators and ternaries", () => {
    expect(evaluateBooleanExpression(expression("TRUE && !FALSE"), leaf)).toBe(true);
    expect(evaluateBooleanExpression(expression("FALSE || TRUE"), leaf)).toBe(true);
    expect(evaluateBooleanExpression(expression("TRUE == FALSE"), leaf)).toBe(false);
    expect(evaluateBooleanExpression(expression("TRUE ? FALSE : TRUE"), leaf)).toBe(false);
  });

  test("short-circuits known operands", () => {
    expect(evaluateBooleanExpression(expression("FALSE && UNKNOWN"), leaf)).toBe(false);
    expect(evaluateBooleanExpression(expression("TRUE || UNKNOWN"), leaf)).toBe(true);
    expect(evaluateBooleanExpression(expression("UNKNOWN && FALSE"), leaf)).toBe(null);
  });
});

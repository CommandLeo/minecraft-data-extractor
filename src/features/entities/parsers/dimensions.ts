import type Parser from "tree-sitter";

import { getMethodArguments, getNumberLiteral, parseJavaSource, typeBaseName } from "#core/java";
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

import type Parser from "tree-sitter";

import {
  fieldName,
  findMethodDeclaration,
  getBinaryOperands,
  getFieldAccess,
  getMethodArguments,
  getNumberLiteral,
  nodeField,
  nodeFieldText,
  nodeText,
  parseJavaSource,
} from "#core/java";
import type { BlockIdConstants } from "#features/blocks/parsers/block-id-constants";

interface SnowExemption {
  /** Block id that keeps the grass alive, such as `snow`. */
  blockId: string;
  /** State field name, such as `LAYERS`. */
  propertyField: string;
  /** Field value that keeps the grass alive, such as `1`. */
  value: string;
}

export interface StayAliveRule {
  /** Above-state exempt from the fluid and light checks. */
  snowExemption: SnowExemption | null;
  /** A full fluid state kills the grass. */
  fluidKills: boolean;
  /** Direction passed to `LightEngine.getLightDampeningInto`. */
  lightDirection: string;
  /** Comparison operator of the final `dampening <op> threshold` return. */
  lightOperator: string;
  /** Dampening threshold of that comparison. */
  lightThreshold: number;
}

const LIGHT_OPERATORS = new Set(["<", "<=", ">", ">="]);

/**
 * Reads `SpreadingSnowyBlock.canStayAlive` into the rule `block.grass` applies to the block
 * above grass. The light merge itself stays in the module; this extracts the source's clauses,
 * constants and direction.
 */
export function parseStayAliveRule(source: string | undefined, blockIds: BlockIdConstants): StayAliveRule | null {
  if (!source) return null;
  const method = findMethodDeclaration(parseJavaSource(source), "canStayAlive");
  const body = method?.childForFieldName("body");
  if (!body) return null;

  const light = parseLightReturn(body);
  if (!light) return null;
  return {
    snowExemption: parseSnowExemption(body, blockIds),
    fluidKills: parseFluidKills(body),
    ...light,
  };
}

/** Whether a dampening value kills the grass for the parsed comparison. */
export function lightKills(rule: Pick<StayAliveRule, "lightOperator" | "lightThreshold">, dampening: number): boolean {
  switch (rule.lightOperator) {
    case "<":
      return dampening >= rule.lightThreshold;
    case "<=":
      return dampening > rule.lightThreshold;
    case ">":
      return dampening <= rule.lightThreshold;
    case ">=":
      return dampening < rule.lightThreshold;
    default:
      return dampening >= rule.lightThreshold;
  }
}

function parseSnowExemption(body: Parser.SyntaxNode, blockIds: BlockIdConstants): SnowExemption | null {
  for (const conditional of body.descendantsOfType("if_statement")) {
    if (!returns(conditional.childForFieldName("consequence"), "true")) continue;
    const condition = conditional.childForFieldName("condition");
    if (!condition) continue;

    const blockId = blockIdFromCondition(condition, blockIds);
    const property = propertyFromCondition(condition);
    const value = numberFromComparison(condition);
    if (blockId && property && value !== null) {
      return { blockId, propertyField: property, value: String(value) };
    }
  }
  return null;
}

function parseFluidKills(body: Parser.SyntaxNode): boolean {
  for (const conditional of body.descendantsOfType("if_statement")) {
    const condition = conditional.childForFieldName("condition");
    if (!condition) continue;
    const calls = condition.descendantsOfType("method_invocation");
    const fluid = calls.some(call => nodeFieldText(call, "name") === "getFluidState");
    const full = calls.some(call => nodeFieldText(call, "name") === "isFull");
    if (!fluid || !full) continue;
    if (returns(conditional.childForFieldName("consequence"), "false")) return true;
  }
  return false;
}

function parseLightReturn(
  body: Parser.SyntaxNode,
): Pick<StayAliveRule, "lightDirection" | "lightOperator" | "lightThreshold"> | null {
  const call = body.descendantsOfType("method_invocation").find(candidate => {
    return (
      nodeFieldText(candidate, "object") === "LightEngine" &&
      nodeFieldText(candidate, "name") === "getLightDampeningInto"
    );
  });
  if (!call) return null;

  const direction = getFieldAccess(getMethodArguments(call)[2]);
  if (direction?.object !== "Direction") return null;

  const variable = body
    .descendantsOfType("variable_declarator")
    .find(declarator => nodeText(nodeField(declarator, "value") ?? declarator).includes("getLightDampeningInto"))
    ?.childForFieldName("name")?.text;
  const statements = body.descendantsOfType("return_statement");
  const returned = variable
    ? statements.find(statement => statement.namedChildren[0]?.childForFieldName("left")?.text === variable)
    : statements.find(statement => statement.namedChildren[0]?.type === "binary_expression");
  const expression = returned?.namedChildren[0];
  const operands = expression ? getBinaryOperands(expression) : null;
  if (!operands || !LIGHT_OPERATORS.has(operands.operator)) return null;
  const threshold = getNumberLiteral(operands.right);
  if (threshold === null) return null;

  return { lightDirection: direction.field.toLowerCase(), lightOperator: operands.operator, lightThreshold: threshold };
}

function blockIdFromCondition(condition: Parser.SyntaxNode, blockIds: BlockIdConstants): string | null {
  for (const access of condition.descendantsOfType("field_access")) {
    const parsed = getFieldAccess(access);
    if (parsed?.object !== "Blocks") continue;
    return blockIds.itemIds.get(parsed.field) ?? blockIds.ids.get(parsed.field) ?? null;
  }
  return null;
}

function propertyFromCondition(condition: Parser.SyntaxNode): string | null {
  const call = condition.descendantsOfType("method_invocation").find(candidate => {
    return nodeFieldText(candidate, "name") === "getValue";
  });
  const argument = call ? getMethodArguments(call)[0] : undefined;
  return argument ? fieldName(argument) : null;
}

function numberFromComparison(condition: Parser.SyntaxNode): number | null {
  for (const expression of condition.descendantsOfType("binary_expression")) {
    const operands = getBinaryOperands(expression);
    if (!operands || operands.operator !== "==") continue;
    const value = getNumberLiteral(operands.right);
    if (value !== null) return value;
  }
  return null;
}

function returns(node: Parser.SyntaxNode | null | undefined, value: "true" | "false"): boolean {
  if (!node) return false;
  const statement =
    node.type === "return_statement" ? node : node.namedChildren.find(child => child.type === "return_statement");
  return statement?.namedChildren[0]?.type === value;
}

import type Parser from "tree-sitter";

import { fieldAccessOrText, getNumberLiteral, unwrapExpression } from "#core/java";
import type { StateProperty, StateSchema } from "#features/blocks/shapes/state";

export interface StateCondition {
  trueKeys: string[];
  falseKeys: string[];
}

/** Reads a condition that only compares one block-state property with a constant. */
export function parseStateCondition(
  condition: Parser.SyntaxNode | null | undefined,
  schema?: StateSchema,
): StateCondition | null {
  if (!condition) return null;
  condition = unwrapExpression(condition);

  if (condition.type === "method_invocation" && condition.childForFieldName("name")?.text === "getValue") {
    const property = conditionProperty(condition, schema);
    if (!property) return null;
    return {
      trueKeys: [`${property.name}=true`],
      falseKeys: [`${property.name}=false`],
    };
  }

  if (condition.type === "binary_expression") {
    const rawLeft = condition.childForFieldName("left");
    const operator = condition.child(1)?.text;
    const rawRight = condition.childForFieldName("right");
    const left = rawLeft ? unwrapExpression(rawLeft) : null;
    const right = rawRight ? unwrapExpression(rawRight) : null;
    if (left?.type === "method_invocation" && left.childForFieldName("name")?.text === "getValue") {
      const property = conditionProperty(left, schema);
      if (!property || !operator || !right) return null;

      if (operator === "==" || operator === "!=") {
        const value = comparatorValue(right);
        if (!value) return null;
        const match = property.values.find(item => item === value);
        if (match === undefined) return null;
        const equalKeys = [`${property.name}=${match}`];
        const otherKeys = property.values.filter(item => item !== match).map(item => `${property.name}=${item}`);
        return operator === "=="
          ? { trueKeys: equalKeys, falseKeys: otherKeys }
          : { trueKeys: otherKeys, falseKeys: equalKeys };
      }

      if (operator === ">=" || operator === "<=" || operator === "<" || operator === ">") {
        const threshold = getNumberLiteral(right);
        if (threshold === null || property.kind !== "integer") return null;
        const trueValues = property.values.filter(item => {
          const number = Number(item);
          if (!Number.isFinite(number)) return false;
          switch (operator) {
            case ">=":
              return number >= threshold;
            case "<=":
              return number <= threshold;
            case "<":
              return number < threshold;
            default:
              return number > threshold;
          }
        });
        const falseValues = property.values.filter(item => !trueValues.includes(item));
        return {
          trueKeys: trueValues.map(item => `${property.name}=${item}`),
          falseKeys: falseValues.map(item => `${property.name}=${item}`),
        };
      }
    }
  }
  return null;
}

function conditionProperty(condition: Parser.SyntaxNode, schema: StateSchema | undefined): StateProperty | undefined {
  const arg = condition.childForFieldName("arguments")?.namedChildren[0];
  const field = arg?.childForFieldName("field")?.text ?? arg?.text.split(".").pop();
  if (!field || !schema) return undefined;
  return schema.byField.get(field) ?? schema.properties.find(property => property.name === field.toLowerCase());
}

function comparatorValue(node: Parser.SyntaxNode): string | null {
  return fieldAccessOrText(node);
}

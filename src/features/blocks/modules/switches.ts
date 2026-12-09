import type Parser from "tree-sitter";

import { fieldAccessOrText, getNumberLiteral, typeBaseName } from "#core/java";
import type { ConstantResolver } from "#features/blocks/parsers/constants";

/**
 * Weathering collections often compute a property with a switch on the
 * WeatherState. This indexes those switches by the property they feed.
 */
export function extractPropertySwitches(field: Parser.SyntaxNode): Map<string, Map<string, number | string>> {
  const switches = new Map<string, Map<string, number | string>>();
  for (const switchNode of field.descendantsOfType("switch_expression")) {
    const block = switchNode.namedChildren.find(c => c.type === "switch_block");
    if (!block) continue;

    const values = new Map<string, number | string>();
    let hasInteger = false;
    for (const rule of block.namedChildren) {
      if (rule.type !== "switch_rule") continue;
      const label = rule.namedChildren.find(c => c.type === "switch_label");
      const id = label?.descendantsOfType("identifier")[0]?.text;
      if (!id) continue;
      const integer = rule
        .descendantsOfType("decimal_integer_literal")
        .map(node => getNumberLiteral(node))
        .find((value): value is number => value !== null);
      const fieldAccess = rule.descendantsOfType("field_access")[0];
      if (integer !== undefined) {
        hasInteger = true;
        values.set(id, integer);
      } else if (fieldAccess) {
        values.set(id, fieldAccess.childForFieldName("field")?.text.toLowerCase() ?? "");
      }
    }

    let property: string | null = null;
    let current: Parser.SyntaxNode | null = switchNode.parent;
    while (current && current.type !== "field_declaration") {
      if (current.type === "method_invocation") {
        const name = current.childForFieldName("name")?.text;
        if (name === "lightLevel") property = "lightEmission";
        else if (name === "instrument") property = "instrument";
        else if (name === "mapColor") property = "mapColor";
        if (property) break;
      }
      if (current.type === "local_variable_declaration") {
        const type = current.childForFieldName("type");
        if (type && typeBaseName(type) === "MapColor") {
          property = "mapColor";
          break;
        }
      }
      current = current.parent;
    }
    if (!property && hasInteger) property = "lightEmission";
    if (property) switches.set(property, values);
  }
  return switches;
}

export function colorOverride(field: Parser.SyntaxNode, color: string, constants?: ConstantResolver): string {
  for (const ternary of field.descendantsOfType("ternary_expression")) {
    const condition = ternary.childForFieldName("condition");
    if (condition?.type !== "binary_expression") continue;
    const left = condition.childForFieldName("left")?.text;
    const operator = condition.child(1)?.text;
    const rightNode = condition.childForFieldName("right");
    if (left !== "color" || operator !== "==") continue;
    const target = rightNode ? fieldAccessOrText(rightNode) : null;
    if (target !== color) continue;
    const consequenceNode = ternary.childForFieldName("consequence");
    const consequence = consequenceNode
      ? (constants?.resolve(consequenceNode) ?? fieldAccessOrText(consequenceNode) ?? "")
      : "";
    if (consequence) return consequence;
  }
  return color;
}

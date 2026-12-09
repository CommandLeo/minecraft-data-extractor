import { getMethodArguments, getNumberLiteral, parseJavaSource } from "#core/java";

export function parseBaseAttackDamage(source: string | undefined): number {
  if (!source) return 1;
  const tree = parseJavaSource(source);
  for (const invocation of tree.rootNode.descendantsOfType("method_invocation")) {
    if (invocation.childForFieldName("name")?.text !== "add") continue;
    const args = getMethodArguments(invocation);
    if (args[0]?.text.includes("ATTACK_DAMAGE")) {
      const value = getNumberLiteral(args[1]);
      if (value !== null) return value;
    }
  }
  return 1;
}

export function parseBaseAttackSpeed(source: string | undefined): number {
  if (!source) return 4;
  const tree = parseJavaSource(source);
  for (const field of tree.rootNode.descendantsOfType("field_declaration")) {
    for (const child of field.namedChildren) {
      if (child.type !== "variable_declarator") continue;
      if (child.childForFieldName("name")?.text !== "DEFAULT_ATTACK_SPEED") continue;
      const value = getNumberLiteral(child.childForFieldName("value"));
      if (value !== null) return value;
    }
  }
  return 4;
}

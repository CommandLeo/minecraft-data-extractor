import { getMethodArguments, getNumberLiteral, parseJavaSource } from "#core/java";
import type { ClassWeaponAttributes } from "#types/item";

export function parseClassWeaponAttributes(source: string | undefined): ClassWeaponAttributes | null {
  if (!source) return null;
  const tree = parseJavaSource(source);
  let attackDamageBonus = 0;
  let attackSpeedBonus = 0;
  let found = false;

  for (const method of tree.rootNode.descendantsOfType("method_declaration")) {
    if (method.childForFieldName("name")?.text !== "createAttributes") continue;
    found = true;
    for (const invocation of method.descendantsOfType("method_invocation")) {
      if (invocation.childForFieldName("name")?.text !== "add") continue;
      const args = getMethodArguments(invocation);
      if (!args[0] || !args[1]) continue;
      const creation =
        args[1].type === "object_creation_expression"
          ? args[1]
          : args[1].descendantsOfType("object_creation_expression")[0];
      const modifierArgs = creation ? getMethodArguments(creation) : [];
      let value = 0;
      if (modifierArgs.length >= 2) value = getNumberLiteral(modifierArgs[1]) ?? 0;
      if (args[0].text.includes("ATTACK_DAMAGE")) attackDamageBonus = value;
      if (args[0].text.includes("ATTACK_SPEED")) attackSpeedBonus = value;
    }
  }
  return found ? { attackDamageBonus, attackSpeedBonus } : null;
}

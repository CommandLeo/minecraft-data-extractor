import { getFieldDeclarators, getMethodArguments, getNumberLiteral, parseJavaSource } from "#core/java";
import type { ArmorMaterialTier, ArmorTypeDefinition } from "#types/item";

import { formatRepairable, type RepairableIds } from "./common.ts";

export function parseArmorMaterials(
  armorMaterialSource: string | undefined,
  armorTypeSource: string | undefined,
  ids: RepairableIds,
): { armorMaterials: Map<string, ArmorMaterialTier>; armorTypes: Map<string, ArmorTypeDefinition> } {
  const armorMaterials = new Map<string, ArmorMaterialTier>();
  const armorTypes = new Map<string, ArmorTypeDefinition>();

  if (armorTypeSource) {
    const tree = parseJavaSource(armorTypeSource);
    for (const constant of tree.rootNode.descendantsOfType("enum_constant")) {
      const name = constant.childForFieldName("name")?.text;
      const args = constant.childForFieldName("arguments")?.namedChildren ?? [];
      if (!name || args.length < 2) continue;
      const slot = args[0]?.descendantsOfType("identifier").pop()?.text.toLowerCase() || "";
      const unitDurability = getNumberLiteral(args[1]) || 0;
      armorTypes.set(name, { name, slot, unitDurability });
    }
  }

  if (armorMaterialSource) {
    const tree = parseJavaSource(armorMaterialSource);
    for (const { name, value } of getFieldDeclarators(tree, true)) {
      if (value.type !== "object_creation_expression") continue;
      const args = getMethodArguments(value);
      if (args.length < 6) continue;

      const durabilityMultiplier = getNumberLiteral(args[0]) || 0;
      const enchantmentValue = getNumberLiteral(args[2]) || 0;
      const toughness = getNumberLiteral(args[4]) || 0;
      const knockbackResistance = getNumberLiteral(args[5]) || 0;
      const repairItem = args.length >= 7 ? formatRepairable(args[6], ids) || "" : "";

      const defense: Record<string, number> = {};
      const defenseInvocation = args[1]
        ?.descendantsOfType("method_invocation")
        .find(i => i.childForFieldName("name")?.text === "makeDefense");
      if (defenseInvocation) {
        const defenseArgs = getMethodArguments(defenseInvocation);
        if (defenseArgs.length >= 5) {
          defense.BOOTS = getNumberLiteral(defenseArgs[0]) || 0;
          defense.LEGGINGS = getNumberLiteral(defenseArgs[1]) || 0;
          defense.CHESTPLATE = getNumberLiteral(defenseArgs[2]) || 0;
          defense.HELMET = getNumberLiteral(defenseArgs[3]) || 0;
          defense.BODY = getNumberLiteral(defenseArgs[4]) || 0;
        }
      }

      if (durabilityMultiplier > 0) {
        armorMaterials.set(name, {
          name,
          durabilityMultiplier,
          defense,
          enchantmentValue,
          toughness,
          knockbackResistance,
          repairItem,
        });
      }
    }
  }

  return { armorMaterials, armorTypes };
}

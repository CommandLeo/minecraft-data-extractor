import { getFieldDeclarators, getMethodArguments, getNumberLiteral, parseJavaSource } from "#core/java";
import type { ToolMaterialTier } from "#types/item";

import { formatRepairable, type RepairableIds } from "./common.ts";

export function parseToolMaterials(source: string | undefined, ids: RepairableIds): Map<string, ToolMaterialTier> {
  const materials = new Map<string, ToolMaterialTier>();
  if (!source) return materials;

  for (const { name, value } of getFieldDeclarators(parseJavaSource(source))) {
    if (value.type !== "object_creation_expression") continue;

    const args = getMethodArguments(value);
    if (args.length < 4) continue;
    const durability = getNumberLiteral(args[1]);
    const speed = getNumberLiteral(args[2]);
    const attackDamageBonus = getNumberLiteral(args[3]);
    if (durability === null || speed === null || attackDamageBonus === null) continue;
    const enchantmentValue = args.length >= 5 ? getNumberLiteral(args[4]) || 0 : 0;
    const repairItem = args.length >= 6 ? formatRepairable(args[5], ids) || "" : "";
    materials.set(name, { name, durability, speed, attackDamageBonus, enchantmentValue, repairItem });
  }
  return materials;
}

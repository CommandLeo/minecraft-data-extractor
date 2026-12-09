import { resolveRepairable } from "#features/items/parsers/common";
import type { ItemEvalState, ItemProperties } from "#features/items/types";
import type { ItemData } from "#types/item";

interface EquipmentMaterial {
  durability: number;
  enchantmentValue: number;
  repairItem: string;
}

/** The durability/enchantability/repair fields shared by armor and tools. */
export function setEquipment(props: ItemProperties, material: EquipmentMaterial, state: ItemEvalState): void {
  props.durability = material.durability;
  props.enchantable = material.enchantmentValue > 0;
  props.repairItems = material.repairItem;
  state.extra.methodStack = 1;
}

export function applyEquipment(row: ItemData, props: ItemProperties, rawTags: Map<string, string[]>): void {
  if (props.durability !== undefined) row.durability = props.durability;
  if (props.enchantable !== undefined) row.enchantable = props.enchantable;
  if (props.repairItems) row.repairItems = resolveRepairable(props.repairItems, rawTags);
}

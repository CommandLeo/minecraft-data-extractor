import { findFieldAccess } from "#core/java";
import type { FeatureModule } from "#core/pipeline/module";
import { ITEM_TAG_DIRECTORIES, loadRawTags } from "#core/tags";
import { parseArmorMaterials } from "#features/items/parsers/armor";
import { itemRepairableIds } from "#features/items/parsers/common";
import type { ItemModuleImpl } from "#features/items/types";
import type { ItemData } from "#types/item";

import { applyEquipment, setEquipment } from "./equipment.ts";

export const armorModule: FeatureModule<ItemData> = {
  id: "item.armor",
  group: "item",
  properties: [
    "durability",
    "enchantable",
    "repairItems",
    "equippable",
    "equipmentSlot",
    "armor",
    "armorDefense",
    "armorToughness",
    "armorKnockbackResistance",
  ],
  requires: ["item.registry", "shared.tag-ids"],
  classes: [
    { key: "armorMaterials", names: ["net/minecraft/world/item/equipment/ArmorMaterials"] },
    { key: "armorType", names: ["net/minecraft/world/item/equipment/ArmorType"] },
  ],
  create(ctx) {
    const rawTags = loadRawTags(ctx.zip, ITEM_TAG_DIRECTORIES);
    const ids = itemRepairableIds(ctx);
    const { armorMaterials, armorTypes } = parseArmorMaterials(
      ctx.source("armorMaterials"),
      ctx.source("armorType"),
      ids,
    );

    const impl: ItemModuleImpl = {
      setters: {
        humanoidArmor(props, { args }, state) {
          if (args.length < 2) return;
          const materialName = findFieldAccess(args[0] ?? null, "ArmorMaterials")?.field ?? args[0]?.text ?? "";
          const typeName = findFieldAccess(args[1] ?? null, "ArmorType")?.field ?? args[1]?.text ?? "";
          const material = armorMaterials.get(materialName);
          const type = armorTypes.get(typeName);
          if (!material || !type) return;
          setEquipment(
            props,
            {
              durability: type.unitDurability * material.durabilityMultiplier,
              enchantmentValue: material.enchantmentValue,
              repairItem: material.repairItem,
            },
            state,
          );
          props.equippable = { slot: type.slot };
          props.armor = {
            slot: type.slot,
            defense: material.defense[type.name] ?? 0,
            ...(material.toughness ? { toughness: material.toughness } : {}),
            ...(material.knockbackResistance ? { knockbackResistance: material.knockbackResistance } : {}),
          };
        },
        wolfArmor: animalArmor("wolfArmor"),
        horseArmor: animalArmor("horseArmor"),
        nautilusArmor: animalArmor("nautilusArmor"),
      },
      apply(row, _ctx, { props }) {
        applyEquipment(row, props, rawTags);
        row.equippable = props.equippable !== undefined;
        if (props.equippable) row.equipmentSlot = props.equippable.slot;
        row.armor = props.armor !== undefined;
        if (props.armor) {
          row.armorDefense = props.armor.defense;
          if (props.armor.toughness !== undefined) row.armorToughness = props.armor.toughness;
          if (props.armor.knockbackResistance !== undefined) {
            row.armorKnockbackResistance = props.armor.knockbackResistance;
          }
        }
      },
    };

    function animalArmor(kind: "wolfArmor" | "horseArmor" | "nautilusArmor") {
      return (
        props: import("#features/items/types").ItemProperties,
        { args }: { args: import("tree-sitter").SyntaxNode[] },
        state: import("#features/items/types").ItemEvalState,
      ) => {
        const materialName = findFieldAccess(args[0] ?? null, "ArmorMaterials")?.field ?? args[0]?.text;
        if (!materialName) return;
        const material = armorMaterials.get(materialName);
        const bodyType = armorTypes.get("BODY");
        if (!material || !bodyType) return;
        if (kind === "wolfArmor") {
          props.durability = bodyType.unitDurability * material.durabilityMultiplier;
          props.repairItems = material.repairItem;
          state.extra.methodStack = 1;
        }
        props.equippable = { slot: bodyType.slot };
        props.armor = {
          slot: bodyType.slot,
          defense: material.defense[bodyType.name] ?? material.defense.BODY ?? 0,
          ...(material.toughness ? { toughness: material.toughness } : {}),
        };
      };
    }

    return impl;
  },
};

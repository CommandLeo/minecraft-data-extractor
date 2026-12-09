import { findFieldAccess, getNumberLiteral } from "#core/java";
import type { FeatureModule } from "#core/pipeline/module";
import { ITEM_TAG_DIRECTORIES, loadRawTags } from "#core/tags";
import { parseClassWeaponAttributes } from "#features/items/parsers/class-weapons";
import { itemRepairableIds } from "#features/items/parsers/common";
import { parseToolMaterials } from "#features/items/parsers/tool-materials";
import type { ItemModuleImpl } from "#features/items/types";
import type { ClassWeaponAttributes, ItemData } from "#types/item";

import { applyEquipment, setEquipment } from "./equipment.ts";
import type { GameDefaultsData } from "./game-defaults.ts";

const STANDARD_TOOLS = new Set(["sword", "axe", "pickaxe", "shovel", "hoe"]);

export const weaponModule: FeatureModule<ItemData> = {
  id: "item.weapon",
  group: "item",
  properties: ["durability", "enchantable", "repairItems", "weapon", "weaponType", "attackDamage", "attackSpeed"],
  requires: ["item.game-defaults", "item.registry", "shared.tag-ids"],
  classes: [
    { key: "toolMaterial", names: ["net/minecraft/world/item/ToolMaterial"] },
    { key: "maceItem", names: ["net/minecraft/world/item/MaceItem"] },
    { key: "tridentItem", names: ["net/minecraft/world/item/TridentItem"] },
  ],
  create(ctx) {
    const defaults = ctx.data<GameDefaultsData>("item.game-defaults");
    const rawTags = loadRawTags(ctx.zip, ITEM_TAG_DIRECTORIES);
    const ids = itemRepairableIds(ctx);
    const materials = parseToolMaterials(ctx.source("toolMaterial"), ids);
    const classAttributes = new Map<string, ClassWeaponAttributes>();
    for (const [className, source] of [
      ["MaceItem", ctx.source("maceItem")],
      ["TridentItem", ctx.source("tridentItem")],
    ] as const) {
      const attributes = parseClassWeaponAttributes(source);
      if (attributes) classAttributes.set(className, attributes);
    }

    const impl: ItemModuleImpl = {
      setters: {
        ...Object.fromEntries(
          [...STANDARD_TOOLS].map(tool => [
            tool,
            (
              props: import("#features/items/types").ItemProperties,
              { args }: { args: import("tree-sitter").SyntaxNode[] },
              state: import("#features/items/types").ItemEvalState,
            ) => {
              if (args.length < 3 || !args[0]) return;
              const material = materials.get(findFieldAccess(args[0], "ToolMaterial")?.field ?? args[0].text);
              const baselineDamage = getNumberLiteral(args[1]);
              const baselineSpeed = getNumberLiteral(args[2]);
              if (!material || baselineDamage === null || baselineSpeed === null) return;
              setEquipment(props, material, state);
              props.weapon = {
                type: tool,
                attackDamage:
                  Math.round((defaults.baseAttackDamage + baselineDamage + material.attackDamageBonus) * 100) / 100,
                attackSpeed: Math.round((defaults.baseAttackSpeed + baselineSpeed) * 100) / 100,
              };
            },
          ]),
        ),
        spear(props, { args }, state) {
          if (args.length < 2 || !args[0]) return;
          const material = materials.get(findFieldAccess(args[0], "ToolMaterial")?.field ?? args[0].text);
          const duration = getNumberLiteral(args[1]);
          if (!material || duration === null) return;
          setEquipment(props, material, state);
          props.weapon = {
            type: "spear",
            attackDamage: Math.round((defaults.baseAttackDamage + material.attackDamageBonus) * 100) / 100,
            attackSpeed: 1 / duration,
          };
        },
        attributes(props, { args }, state) {
          const target = args[0]?.type === "method_invocation" ? args[0].childForFieldName("object")?.text : null;
          if (!target) return;
          const classWeapon = classAttributes.get(target);
          if (!classWeapon) return;
          props.weapon = {
            type: state.candidate.fieldNameLower,
            attackDamage: Math.round((defaults.baseAttackDamage + classWeapon.attackDamageBonus) * 100) / 100,
            attackSpeed: Math.round((defaults.baseAttackSpeed + classWeapon.attackSpeedBonus) * 100) / 100,
          };
        },
      },
      apply(row, _ctx, { props }) {
        applyEquipment(row, props, rawTags);
        row.weapon = props.weapon !== undefined;
        if (!props.weapon) return;
        row.weaponType = props.weapon.type;
        row.attackDamage = props.weapon.attackDamage;
        row.attackSpeed = props.weapon.attackSpeed;
      },
    };
    return impl;
  },
};

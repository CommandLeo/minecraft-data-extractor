import type Parser from "tree-sitter";

import { findFieldAccess } from "#core/java";
import type { FeatureModule } from "#core/pipeline/module";
import type { ItemModuleImpl, ItemSetterHandler } from "#features/items/types";
import type { ItemData } from "#types/item";

const FACTORY_SLOTS: Record<string, string> = {
  saddle: "saddle",
  harness: "body",
  llamaSwag: "body",
};

/** Slot from an equipment builder, a factory call (`Equippable.harness(...)`) or a method reference (`Equippable::saddle`). */
function equippableSlot(node: Parser.SyntaxNode | null | undefined): string | undefined {
  const access = findFieldAccess(node, "EquipmentSlot");
  if (access?.field) return access.field.toLowerCase();

  for (const invocation of node?.descendantsOfType("method_invocation") ?? []) {
    const slot = FACTORY_SLOTS[invocation.childForFieldName("name")?.text ?? ""];
    if (slot) return slot;
  }

  const reference = node?.descendantsOfType("method_reference").at(-1);
  return FACTORY_SLOTS[reference?.namedChildren.at(-1)?.text ?? ""];
}

const equippableComponent: ItemSetterHandler = (props, { args }) => {
  if (args.length < 2 || !args[0] || !args[1]) return;
  const component = findFieldAccess(args[0], "DataComponents");
  if (component?.field !== "EQUIPPABLE") return;

  const slot = equippableSlot(args[1]);
  if (slot) props.equippable = { slot };
};

export const equippableModule: FeatureModule<ItemData> = {
  id: "item.equippable",
  group: "item",
  properties: ["equippable", "equipmentSlot"],
  create() {
    const impl: ItemModuleImpl = {
      setters: {
        equippable(props, { args }) {
          const slot = equippableSlot(args[0]);
          if (slot) props.equippable = { slot };
        },
        equippableUnswappable(props, { args }) {
          const slot = equippableSlot(args[0]);
          if (slot) props.equippable = { slot };
        },
        component: equippableComponent,
        delayedComponent: equippableComponent,
      },
      apply(row, _ctx, { props }) {
        row.equippable = props.equippable !== undefined;
        if (props.equippable) row.equipmentSlot = props.equippable.slot;
      },
    };
    return impl;
  },
};

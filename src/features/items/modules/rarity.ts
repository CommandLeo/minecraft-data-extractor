import { findFieldAccess } from "#core/java";
import type { FeatureModule } from "#core/pipeline/module";
import type { ItemModuleImpl } from "#features/items/types";
import type { ItemData } from "#types/item";

export const rarityModule: FeatureModule<ItemData> = {
  id: "item.rarity",
  group: "item",
  properties: ["rarity"],
  create() {
    const impl: ItemModuleImpl = {
      initProps(props) {
        props.rarity = "common";
      },
      setters: {
        rarity(props, { args }) {
          const access = findFieldAccess(args[0], "Rarity");
          if (access?.field) props.rarity = access.field.toLowerCase();
        },
      },
      apply(row, _ctx, { props }) {
        row.rarity = props.rarity ?? "common";
      },
    };
    return impl;
  },
};

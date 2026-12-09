import type { FeatureModule } from "#core/pipeline/module";
import type { ItemModuleImpl } from "#features/items/types";
import type { ItemData } from "#types/item";

export const fireImmuneModule: FeatureModule<ItemData> = {
  id: "item.fire-resistant",
  group: "item",
  properties: ["fireImmune"],
  create() {
    const impl: ItemModuleImpl = {
      initProps(props) {
        props.fireImmune = false;
      },
      setters: {
        fireResistant(props) {
          props.fireImmune = true;
        },
      },
      apply(row, _ctx, { props }) {
        row.fireImmune = props.fireImmune ?? false;
      },
    };
    return impl;
  },
};

export const enchantableModule: FeatureModule<ItemData> = {
  id: "item.enchantable",
  group: "item",
  properties: ["enchantable"],
  create() {
    const impl: ItemModuleImpl = {
      initProps(props) {
        props.enchantable = false;
      },
      setters: {
        enchantable(props) {
          props.enchantable = true;
        },
      },
      apply(row, _ctx, { props }) {
        row.enchantable = props.enchantable ?? false;
      },
    };
    return impl;
  },
};

import type { FeatureModule } from "#core/pipeline/module";
import { isExplosionDamageResistant } from "#features/items/parsers/special";
import type { ItemModuleImpl } from "#features/items/types";
import type { ItemData } from "#types/item";

export const blastResistantModule: FeatureModule<ItemData> = {
  id: "item.blast-resistant",
  group: "item",
  properties: ["explosionImmune"],
  create() {
    const impl: ItemModuleImpl = {
      initProps(props) {
        props.explosionImmune = false;
      },
      setters: {
        delayedComponent(props, { args }) {
          if (isExplosionDamageResistant(args)) props.explosionImmune = true;
        },
        component(props, { args }) {
          if (isExplosionDamageResistant(args)) props.explosionImmune = true;
        },
      },
      apply(row, _ctx, { props }) {
        row.explosionImmune = props.explosionImmune ?? false;
      },
    };
    return impl;
  },
};

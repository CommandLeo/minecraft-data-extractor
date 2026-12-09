import { getNumberLiteral } from "#core/java";
import type { FeatureModule } from "#core/pipeline/module";
import { propertyDefault } from "#features/blocks/defaults";
import type { BlockModuleImpl } from "#features/blocks/types";
import type { EvaluatedBlockProperties } from "#types/block";

export const destroyModule: FeatureModule<import("#types/block").BlockData> = {
  id: "block.destroy",
  group: "block",
  properties: ["destroyTime", "explosionResistance"],
  create() {
    const impl: BlockModuleImpl = {
      initDefaults(props: EvaluatedBlockProperties, parsed) {
        props.destroyTime = propertyDefault(parsed, "destroyTime", 0);
        props.explosionResistance = propertyDefault(parsed, "explosionResistance", 0);
      },
      setters: {
        strength(props, { args }) {
          if (args.length === 1) {
            const value = getNumberLiteral(args[0]);
            if (value !== null) {
              props.destroyTime = value;
              props.explosionResistance = value;
            }
          } else if (args.length >= 2) {
            const destroyTime = getNumberLiteral(args[0]);
            const resistance = getNumberLiteral(args[1]);
            if (destroyTime !== null) props.destroyTime = destroyTime;
            if (resistance !== null) props.explosionResistance = resistance;
          }
        },
        instabreak(props) {
          props.destroyTime = 0;
          props.explosionResistance = 0;
        },
        destroyTime(props, { args }) {
          const value = getNumberLiteral(args[0]);
          if (value !== null) props.destroyTime = value;
        },
        explosionResistance(props, { args }) {
          const value = getNumberLiteral(args[0]);
          if (value !== null) props.explosionResistance = value;
        },
      },
      apply(row, _ctx, { props }) {
        row.destroyTime = props.destroyTime;
        row.explosionResistance = props.explosionResistance;
      },
    };
    return impl;
  },
};

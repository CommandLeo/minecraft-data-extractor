import type { FeatureModule } from "#core/pipeline/module";
import { propertyDefault } from "#features/blocks/defaults";
import type { BlockModuleImpl } from "#features/blocks/types";
import type { BlockData } from "#types/block";

export const collisionModule: FeatureModule<BlockData> = {
  id: "block.collision",
  group: "block",
  properties: ["hasCollision", "canOcclude"],
  create() {
    const impl: BlockModuleImpl = {
      initDefaults(props, parsed) {
        props.hasCollision = propertyDefault(parsed, "hasCollision", true);
        props.canOcclude = propertyDefault(parsed, "canOcclude", true);
        props.forceSolidOn = propertyDefault(parsed, "forceSolidOn", false);
        props.forceSolidOff = propertyDefault(parsed, "forceSolidOff", false);
        props.dynamicShape = propertyDefault(parsed, "dynamicShape", false);
      },
      setters: {
        noCollision(props) {
          props.hasCollision = false;
          props.canOcclude = false;
        },
        noOcclusion(props) {
          props.canOcclude = false;
        },
        forceSolidOn(props) {
          props.forceSolidOn = true;
        },
        forceSolidOff(props) {
          props.forceSolidOff = true;
        },
        dynamicShape(props) {
          props.dynamicShape = true;
        },
      },
      apply(row, _ctx, { props }) {
        row.hasCollision = props.hasCollision;
        row.canOcclude = props.canOcclude;
      },
    };
    return impl;
  },
};

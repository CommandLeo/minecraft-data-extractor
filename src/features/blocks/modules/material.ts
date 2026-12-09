import type { FeatureModule } from "#core/pipeline/module";
import { propertyDefault } from "#features/blocks/defaults";
import type { BlockModuleImpl } from "#features/blocks/types";
import type { BlockData } from "#types/block";

export const materialModule: FeatureModule<BlockData> = {
  id: "block.material",
  group: "block",
  properties: ["liquid", "replaceable", "requiresCorrectToolForDrops", "hasLootTable", "ignitedByLava"],
  create() {
    const impl: BlockModuleImpl = {
      initDefaults(props, parsed) {
        props.liquid = propertyDefault(parsed, "liquid", false);
        props.replaceable = propertyDefault(parsed, "replaceable", false);
        props.randomTicks = propertyDefault(parsed, "isRandomlyTicking", false);
        props.requiresCorrectToolForDrops = propertyDefault(parsed, "requiresCorrectToolForDrops", false);
        props.hasLootTable = true;
        props.ignitedByLava = propertyDefault(parsed, "ignitedByLava", false);
      },
      setters: {
        liquid(props) {
          props.liquid = true;
        },
        replaceable(props) {
          props.replaceable = true;
        },
        randomTicks(props) {
          props.randomTicks = true;
        },
        requiresCorrectToolForDrops(props) {
          props.requiresCorrectToolForDrops = true;
        },
        noLootTable(props) {
          props.hasLootTable = false;
        },
        ignitedByLava(props) {
          props.ignitedByLava = true;
        },
      },
      apply(row, _ctx, { props }) {
        row.liquid = props.liquid;
        row.replaceable = props.replaceable;
        row.requiresCorrectToolForDrops = props.requiresCorrectToolForDrops;
        row.hasLootTable = props.hasLootTable;
        row.ignitedByLava = props.ignitedByLava;
      },
    };
    return impl;
  },
};

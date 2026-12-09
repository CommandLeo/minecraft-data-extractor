import type { FeatureModule } from "#core/pipeline/module";
import { ITEM_TAG_DIRECTORIES, loadRawTags, resolveTag } from "#core/tags";
import type { ItemModuleImpl } from "#features/items/types";
import type { ItemData } from "#types/item";

export const brewingFuelModule: FeatureModule<ItemData> = {
  id: "item.brewing-fuel",
  group: "item",
  properties: ["brewingFuel"],
  create(ctx) {
    const fuelItems = new Set(resolveTag(loadRawTags(ctx.zip, ITEM_TAG_DIRECTORIES), "minecraft:brewing_fuel"));
    const impl: ItemModuleImpl = {
      initProps(props) {
        props.brewingFuel = false;
      },
      setters: {
        brewingFuel(props) {
          props.brewingFuel = true;
        },
      },
      apply(row, _ctx, { candidate, props }) {
        row.brewingFuel = props.brewingFuel || fuelItems.has(`minecraft:${candidate.id}`);
      },
    };
    return impl;
  },
};

import type { FeatureModule } from "#core/pipeline/module";
import { isWaypointHideComponent } from "#features/items/parsers/special";
import type { ItemModuleImpl } from "#features/items/types";
import type { ItemData } from "#types/item";

export const waypointModule: FeatureModule<ItemData> = {
  id: "item.waypoint",
  group: "item",
  properties: ["hidesWaypoint"],
  create() {
    const impl: ItemModuleImpl = {
      initProps(props) {
        props.hidesWaypoint = false;
      },
      setters: {
        addHideAttribute(props) {
          props.hidesWaypoint = true;
        },
        component(props, { args }) {
          if (isWaypointHideComponent(args)) props.hidesWaypoint = true;
        },
      },
      apply(row, _ctx, { props }) {
        row.hidesWaypoint = props.hidesWaypoint ?? false;
      },
    };
    return impl;
  },
};

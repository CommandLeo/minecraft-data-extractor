import { getNumberLiteral } from "#core/java";
import type { FeatureModule } from "#core/pipeline/module";
import type { ItemModuleImpl } from "#features/items/types";
import type { ItemData } from "#types/item";

import type { GameDefaultsData } from "./game-defaults.ts";

export const stackModule: FeatureModule<ItemData> = {
  id: "item.stack",
  group: "item",
  properties: ["stackSize", "durability"],
  requires: ["item.game-defaults"],
  create(ctx) {
    const defaults = ctx.data<GameDefaultsData>("item.game-defaults");
    const impl: ItemModuleImpl = {
      initProps(props, state) {
        props.stackSize = defaults.defaultMaxStackSize;
        state.extra.explicitStack = null;
        state.extra.methodStack = null;
      },
      setters: {
        stacksTo(props, { args }, state) {
          const value = getNumberLiteral(args[0]);
          if (value !== null) state.extra.explicitStack = value;
        },
        durability(props, { args }, state) {
          const value = getNumberLiteral(args[0]);
          if (value !== null) props.durability = value;
          state.extra.methodStack = 1;
        },
      },
      finalizeProps(props, state) {
        const explicit = state.extra.explicitStack as number | null;
        const method = state.extra.methodStack as number | null;
        if (explicit !== null) props.stackSize = explicit;
        else if (method !== null) props.stackSize = method;
        else if (props.durability !== undefined && props.durability > 0) props.stackSize = 1;
      },
      apply(row, _ctx, { props }) {
        row.stackSize = props.stackSize;
        if (props.durability !== undefined) row.durability = props.durability;
      },
    };
    // Any properties method that implies a stack size counts as a method stack.
    const setters = impl.setters!;
    for (const [method, size] of defaults.propertiesMethodStackSizes) {
      if (setters[method]) continue;
      setters[method] = (_props, _call, state) => {
        state.extra.methodStack = size;
      };
    }
    return impl;
  },
};

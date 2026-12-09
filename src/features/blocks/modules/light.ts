import { parseJavaSource } from "#core/java";
import type { FeatureModule } from "#core/pipeline/module";
import { createConstantResolver } from "#features/blocks/parsers/constants";
import { evaluateLight, type LightContext } from "#features/blocks/parsers/evaluators";
import { createBlockSchemaResolver } from "#features/blocks/registry";
import { createSources } from "#features/blocks/shapes/sources";
import type { BlockModuleImpl } from "#features/blocks/types";
import type { BlockData } from "#types/block";

import { extractPropertySwitches } from "./switches.ts";

export { evaluateLight, type LightContext };

export const lightModule: FeatureModule<BlockData> = {
  id: "block.light",
  group: "block",
  properties: ["lightEmission"],
  classes: [
    {
      key: "net/minecraft/world/level/block/CandleBlock",
      names: ["net/minecraft/world/level/block/CandleBlock"],
      optional: true,
    },
    {
      key: "net/minecraft/world/level/block/SeaPickleBlock",
      names: ["net/minecraft/world/level/block/SeaPickleBlock"],
      optional: true,
    },
    {
      key: "net/minecraft/world/level/block/RespawnAnchorBlock",
      names: ["net/minecraft/world/level/block/RespawnAnchorBlock"],
      optional: true,
    },
    {
      key: "net/minecraft/world/level/block/LightBlock",
      names: ["net/minecraft/world/level/block/LightBlock"],
      optional: true,
    },
  ],
  create(ctx) {
    const blocksSource = ctx.source("blocks");
    const blocksTree = blocksSource ? parseJavaSource(blocksSource) : undefined;
    const sources = createSources(ctx);
    const constants = createConstantResolver({
      CandleBlock: sources.source("net/minecraft/world/level/block/CandleBlock"),
      LightBlock: sources.source("net/minecraft/world/level/block/LightBlock"),
    });
    const schemaFor = createBlockSchemaResolver(sources, blocksTree);

    const impl: BlockModuleImpl = {
      initDefaults(props) {
        props.lightEmission = 0;
      },
      setters: {
        lightLevel(props, { args }, state) {
          const context: LightContext = {
            blocksTree,
            constants,
            sources,
            schema: schemaFor(state.declaration),
          };
          const value = evaluateLight(args[0], context);
          if (value !== null) props.lightEmission = value;
        },
      },
      finalizeProps(props, variant, state) {
        if (!variant || variant.kind !== "weather") return;
        const switched = extractPropertySwitches(state.declaration).get("lightEmission")?.get(variant.state);
        if (typeof switched !== "number") return;
        props.lightEmission =
          typeof props.lightEmission === "object" && props.lightEmission !== null
            ? { "lit=true": switched, "lit=false": 0 }
            : switched;
      },
      apply(row, _ctx, { props }) {
        row.lightEmission = props.lightEmission;
      },
    };
    return impl;
  },
};

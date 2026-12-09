import { getClassHierarchy, readJavaClassHeader } from "#core/classfile";
import type { ClassRef, FeatureModule } from "#core/pipeline/module";
import type { Jar } from "#core/zip";
import { buildConditionalMap, collapseEquivalentValues } from "#features/blocks/shapes/conditions";
import { createShapeWarningContext } from "#features/blocks/shapes/context";
import { canonicalStateValue } from "#features/blocks/shapes/directions";
import { UnsupportedShape } from "#features/blocks/shapes/evaluator";
import { defaultState, enumerateStatesFor, getCachedSchema } from "#features/blocks/shapes/state";
import type { BlockModuleImpl } from "#features/blocks/types";
import type { BlockData } from "#types/block";

const BLOCK_PREFIX = "net/minecraft/world/level/block/";

export const randomTicksModule: FeatureModule<BlockData> = {
  id: "block.random-ticks",
  group: "block",
  properties: ["randomTicks"],
  requires: ["block.material", "shared.collision-shapes"],
  classes: ({ zip }) => randomTickClassRefs(zip),
  create(moduleCtx) {
    const { sources, evaluator, schemaCache, warnOnce } = createShapeWarningContext(moduleCtx);

    const impl: BlockModuleImpl = {
      apply(row, ctx, { candidate, props, variant }) {
        const className = candidate.className ?? "";
        const internal = className ? sources.internalName(className) : undefined;

        if (variant?.kind === "weather") {
          row.randomTicks = !variant.prefix.includes("waxed") && variant.state !== "OXIDIZED";
          return;
        }

        if (!internal || !ctx.classHierarchy.overridesMethod(className, "isRandomlyTicking")) {
          row.randomTicks = props.randomTicks;
          return;
        }

        // LiquidBlock delegates to the fluid state, which the block schema cannot express.
        if (className === "LiquidBlock") {
          row.randomTicks = props.randomTicks;
          return;
        }

        const schema = getCachedSchema(schemaCache, sources, internal);
        try {
          const probe = evaluator.booleanMethod(candidate, schema, defaultState(schema), "isRandomlyTicking");
          if (!probe) throw new UnsupportedShape(`isRandomlyTicking did not return a boolean`);
          const states = probe.reads.size === 0 ? [defaultState(schema)] : enumerateStatesFor(schema, probe.reads);
          const entries = states.map(state => {
            const result = evaluator.booleanMethod(candidate, schema, state, "isRandomlyTicking");
            if (!result) throw new UnsupportedShape(`isRandomlyTicking did not return a boolean`);
            return { values: state.values, value: result.value };
          });
          row.randomTicks = collapseEquivalentValues(buildConditionalMap(entries), canonicalStateValue);
        } catch (error) {
          if (!(error instanceof UnsupportedShape)) throw error;
          warnOnce(
            `randomTicks:${internal}`,
            `randomTicks: ${className}.isRandomlyTicking could not be evaluated; using the static flag`,
          );
          row.randomTicks = props.randomTicks;
        }
      },
    };
    return impl;
  },
};

/** Classes that override isRandomlyTicking but do not define a shape. */
function randomTickClassRefs(zip: Jar): ClassRef[] {
  const refs = new Map<string, ClassRef>();
  const hierarchy = getClassHierarchy(zip, BLOCK_PREFIX);
  for (const [name, header] of hierarchy.entries()) {
    if (!header.methodNames.has("isRandomlyTicking")) continue;
    let current: string | null = name;
    while (current && current.startsWith(BLOCK_PREFIX)) {
      refs.set(current, { key: current, names: [current] });
      current = readJavaClassHeader(zip, current)?.superClass ?? null;
    }
  }
  return [...refs.values()];
}

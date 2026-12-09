import { buildConditionalMap, collapseEquivalentValues } from "#features/blocks/shapes/conditions";
import { createShapeModule } from "#features/blocks/shapes/context";
import { canonicalStateValue } from "#features/blocks/shapes/directions";
import { UnsupportedShape, type ShapeEvaluator } from "#features/blocks/shapes/evaluator";
import { isFullShape } from "#features/blocks/shapes/shape";
import {
  defaultState,
  enumerateStatesFor,
  getCachedSchema,
  type BlockStateValues,
  type StateSchema,
} from "#features/blocks/shapes/state";
import type { BlockCandidate } from "#features/blocks/types";
import type { ConditionalBoolean } from "#types/block";

export const solidRenderModule = createShapeModule(
  "block.solid-render",
  ["solidRender"],
  (row, ctx, { candidate, props }, { sources, evaluator, schemaCache, warnOnce }) => {
    if (!props.canOcclude) {
      row.solidRender = false;
      return;
    }

    const className = candidate.className ?? "";
    const internal = candidate.className ? sources.internalName(candidate.className) : undefined;
    if (!internal) {
      row.solidRender = true;
      return;
    }

    const shapeMethods = ["getShape", "getOcclusionShape", "getCollisionShape"];
    const stateDependent = shapeMethods.some(method => ctx.classHierarchy.overridesMethod(className, method));
    if (!stateDependent) {
      row.solidRender = true;
      return;
    }

    const schema = getCachedSchema(schemaCache, sources, internal);
    const occlusionOverridden = ctx.classHierarchy.overridesMethod(className, "getOcclusionShape");
    let rows: Array<{ state: BlockStateValues; value: boolean }> = [];
    try {
      let names = new Set<string>();
      let states = [defaultState(schema)];
      for (;;) {
        rows = states.map(state => ({ state, value: isSolidRender(candidate, schema, state, evaluator) }));
        const reads = occlusionOverridden ? allShapeProperties(schema) : evaluator.readStatePropertiesFor(candidate);
        if (sameNames(names, reads)) break;
        names = new Set(reads);
        states = enumerateStatesFor(schema, names);
      }
    } catch (error) {
      if (!(error instanceof UnsupportedShape)) throw error;
      warnOnce(
        `solid-render:${internal}`,
        `block.solid-render: ${className} shape could not be evaluated; using the class shape`,
      );
      row.solidRender = !ctx.classHierarchy.isNonFullShape(className);
      return;
    }

    const order = (name: string) => schema.properties.findIndex(property => property.name === name);
    const entries = rows.map(({ state, value }) => ({ values: new Map(state.values), value }));
    row.solidRender = collapseEquivalentValues(
      buildConditionalMap(entries, { order }),
      canonicalStateValue,
    ) as ConditionalBoolean;
  },
);

function isSolidRender(
  candidate: BlockCandidate,
  schema: StateSchema,
  state: BlockStateValues,
  evaluator: ShapeEvaluator,
): boolean {
  const renderShape = evaluator.shape(candidate, schema, state, "getShape");
  return isFullShape(evaluator.occlusionShape(candidate, schema, state, renderShape));
}

function allShapeProperties(schema: StateSchema): Set<string> {
  return new Set(schema.properties.filter(property => !schema.ignored.has(property.name)).map(p => p.name));
}

function sameNames(first: ReadonlySet<string>, second: ReadonlySet<string>): boolean {
  return first.size === second.size && [...first].every(name => second.has(name));
}

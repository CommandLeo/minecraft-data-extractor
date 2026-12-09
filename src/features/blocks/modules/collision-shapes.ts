import { printWarning } from "#core/log";
import type { FeatureModule } from "#core/pipeline/module";
import {
  ENTITY_COLLISION_CONTEXTS,
  POSITIONAL_COLLISION_CONTEXTS,
  type CollisionContextKind,
} from "#features/blocks/shapes/collision-context";
import { createShapeContext } from "#features/blocks/shapes/context";
import { UnsupportedShape } from "#features/blocks/shapes/evaluator";
import { buildBooleanField, buildCollisionFields, type MeasuredState } from "#features/blocks/shapes/genericize";
import { computeLegacySolid } from "#features/blocks/shapes/legacy-solid";
import { measureShape, type Measurements } from "#features/blocks/shapes/measure";
import { block, empty } from "#features/blocks/shapes/shape";
import { shulkerOpenShape, shulkerPseudoSchema } from "#features/blocks/shapes/shulker";
import {
  EMPTY_SCHEMA,
  enumerateStates,
  parseStateSchema,
  stateKey,
  type BlockStateValues,
  type StateSchema,
} from "#features/blocks/shapes/state";
import type { BlockModuleImpl } from "#features/blocks/types";
import type { BlockData } from "#types/block";

export const collisionShapesModule: FeatureModule<BlockData> = {
  id: "block.collision-shapes",
  group: "block",
  properties: [
    "hasCollision",
    "legacySolid",
    "outerCollisionSide",
    "outerCollisionTop",
    "outerCollisionBottom",
    "collisionSide",
    "collisionTop",
    "collisionBottom",
    "fullCube",
    "topFaceCollision",
    "bottomFaceCollision",
    "sideFaceCollision",
  ],
  requires: ["block.collision", "shared.collision-shapes"],
  create(moduleCtx) {
    const { sources, evaluator, schemaCache } = createShapeContext(moduleCtx);
    const collisionCache = new WeakMap<object, Map<string, Partial<BlockData>>>();
    const warned = new Set<string>();

    const impl: BlockModuleImpl = {
      apply(row, ctx, { candidate, props }) {
        const internal = candidate.className ? sources.internalName(candidate.className) : undefined;
        const overridesCollision = candidate.className
          ? ctx.classHierarchy.overridesMethod(candidate.className, "getCollisionShape")
          : false;
        if (!props.hasCollision && !overridesCollision) {
          clearExtents(row);
          row.legacySolid = computeLegacySolid(props, measureShape(empty()));
          return;
        }

        const cacheKey = `${internal ?? ""}:${props.hasCollision}`;
        const cached = collisionCache.get(candidate.field)?.get(cacheKey);
        if (cached) {
          Object.assign(row, cached);
          return;
        }

        let schema = schemaCache.get(internal ?? "");
        if (!schema) {
          schema = internal ? parseStateSchema(sources, internal) : EMPTY_SCHEMA;
          schemaCache.set(internal ?? "", schema);
        }

        let fields: Partial<BlockData>;
        if (candidate.blockId.includes("shulker_box")) {
          // Shulker boxes have no open block state; the block entity changes both shape and conductivity.
          const { schema: pseudo, base, facings } = shulkerPseudoSchema(schema);
          const entries: MeasuredState[] = [];
          for (const facing of facings) {
            for (const isOpen of ["false", "true"]) {
              const state = { values: new Map(base).set("facing", facing).set("open", isOpen) };
              const measure = measureShape(isOpen === "false" ? block() : shulkerOpenShape(facing));
              entries.push({ state, measure });
            }
          }
          fields = buildCollisionFields(pseudo, entries);
          fields.legacySolid = buildBooleanField(
            pseudo,
            entries.map(entry => ({ state: entry.state, value: computeLegacySolid(props, entry.measure) })),
          );
        } else {
          const measured: MeasuredState[] = [];
          const reads = evaluator.readStatePropertiesFor(candidate);
          const seen = new Map<string, Measurements>();
          let states: BlockStateValues[] = [];
          let outputSchema = schema;
          let contexts: CollisionContextKind[] = ["above"];
          let useContext = false;
          try {
            // The live read set grows as shapes evaluate. A property ignored by default
            // must be enumerated and keyed when the shape actually reads it.
            let ignored = new Set([...schema.ignored].filter(name => !reads.has(name)));
            evaluator.resetCollisionContextUsage();
            for (;;) {
              outputSchema = ignored.size === schema.ignored.size ? schema : { ...schema, ignored };
              states = enumerateCollisionStates(candidate.blockId, outputSchema);
              measured.length = 0;
              for (const state of states) {
                for (const context of contexts) {
                  const key = `${context}|${stateProjection(state, reads)}`;
                  let measure = seen.get(key);
                  if (!measure) {
                    try {
                      measure = measureShape(evaluator.collisionShape(candidate, schema, state, context));
                    } catch (error) {
                      if (!(error instanceof UnsupportedShape) || context === "above") throw error;
                      const warningKey = `${candidate.blockId}:${context}:${error.message}`;
                      if (!warned.has(warningKey)) {
                        warned.add(warningKey);
                        printWarning(
                          `block.collision-shapes: ${candidate.blockId} has no ${context} collision (${error.message})`,
                        );
                      }
                      measure = measureShape(empty());
                    }
                    seen.set(key, measure);
                  }
                  measured.push({ state, measure, context: useContext ? context : undefined });
                }
              }

              const nextContexts = contextsFor(evaluator.collisionContextUsage());
              if (nextContexts.length > contexts.length) {
                contexts = nextContexts;
                useContext = true;
                continue;
              }

              const nextIgnored = new Set([...schema.ignored].filter(name => !reads.has(name)));
              if (nextIgnored.size === ignored.size) break;
              ignored = nextIgnored;
            }
          } catch (error) {
            if (error instanceof UnsupportedShape) {
              const key = `${candidate.blockId}:${error.message}`;
              if (!warned.has(key)) {
                warned.add(key);
                printWarning(
                  `block.collision-shapes: ${candidate.blockId} fell back to a full block (${error.message})`,
                );
              }
              measured.length = 0;
              const fallbackStates = states.length > 0 ? states : enumerateCollisionStates(candidate.blockId, schema);
              for (const state of fallbackStates) {
                for (const context of useContext ? contexts : [undefined]) {
                  measured.push({ state, measure: measureShape(block()), context });
                }
              }
            } else {
              throw error;
            }
          }
          fields = buildCollisionFields(outputSchema, measured);

          const solidStates = states.length > 0 ? states : uniqueStates(measured, outputSchema);
          const solidMeasures = new Map<string, Measurements>();
          if (!useContext) {
            for (const measuredEntry of measured) {
              if (measuredEntry.context === undefined) {
                solidMeasures.set(stateKey(measuredEntry.state, outputSchema.properties), measuredEntry.measure);
              }
            }
          }
          const solidEntries = solidStates.map(state => {
            const key = stateKey(state, outputSchema.properties);
            let measure = solidMeasures.get(key);
            if (!measure) {
              try {
                measure = measureShape(evaluator.collisionShape(candidate, schema, state, "empty"));
              } catch (error) {
                if (!(error instanceof UnsupportedShape)) throw error;
                measure = measureShape(block());
              }
            }
            return { state, value: computeLegacySolid(props, measure) };
          });
          fields.legacySolid = buildBooleanField(outputSchema, solidEntries);
        }

        const entry = collisionCache.get(candidate.field) ?? new Map<string, Partial<BlockData>>();
        entry.set(cacheKey, fields);
        collisionCache.set(candidate.field, entry);
        Object.assign(row, fields);
      },
    };
    return impl;
  },
};

/** Vanilla state invariants that the property schema cannot express. */
export function isReachableState(blockId: string, state: BlockStateValues): boolean {
  if (blockId === "scaffolding") {
    // Scaffolding always sets bottom=false when distance is 0.
    return !(state.values.get("bottom") === "true" && state.values.get("distance") === "0");
  }
  return true;
}

function enumerateCollisionStates(blockId: string, schema: StateSchema): BlockStateValues[] {
  return enumerateStates(schema).filter(state => isReachableState(blockId, state));
}

function contextsFor(usage: { positional: boolean; entity: boolean }): CollisionContextKind[] {
  const contexts: CollisionContextKind[] = ["above"];
  if (usage.positional) contexts.push(...POSITIONAL_COLLISION_CONTEXTS.filter(kind => kind !== "above"));
  if (usage.entity) contexts.push(...ENTITY_COLLISION_CONTEXTS);
  return contexts;
}

function clearExtents(row: BlockData): void {
  row.outerCollisionSide = null;
  row.outerCollisionTop = null;
  row.outerCollisionBottom = null;
  row.collisionSide = null;
  row.collisionTop = null;
  row.collisionBottom = null;
  row.fullCube = false;
  row.topFaceCollision = false;
  row.bottomFaceCollision = false;
  row.sideFaceCollision = false;
}

function uniqueStates(entries: MeasuredState[], schema: StateSchema): BlockStateValues[] {
  const states = new Map<string, BlockStateValues>();
  for (const entry of entries) states.set(stateKey(entry.state, schema.properties), entry.state);
  return [...states.values()];
}

function stateProjection(state: BlockStateValues, properties: ReadonlySet<string>): string {
  let key = "";
  for (const name of properties) key += `${name}=${state.values.get(name) ?? ""};`;
  return key;
}

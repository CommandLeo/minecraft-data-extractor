import { buildConditionalMap, collapseEquivalentValues } from "#features/blocks/shapes/conditions";
import { createShapeModule } from "#features/blocks/shapes/context";
import { canonicalStateValue } from "#features/blocks/shapes/directions";
import { UnsupportedShape, type ShapeEvaluator } from "#features/blocks/shapes/evaluator";
import { block, empty, hasCenterSquare, hasFullFace, hasRim, type VoxelShape } from "#features/blocks/shapes/shape";
import { shulkerOpenSupportShape, shulkerPseudoSchema } from "#features/blocks/shapes/shulker";
import {
  defaultState,
  enumerateStatesFor,
  getCachedSchema,
  type BlockStateValues,
  type StateSchema,
} from "#features/blocks/shapes/state";
import type { BlockCandidate } from "#features/blocks/types";
import type { BlockData, ConditionalBoolean } from "#types/block";

const FIELDS = [
  "topFaceFull",
  "bottomFaceFull",
  "sideFaceFull",
  "topFaceCenter",
  "bottomFaceCenter",
  "topFaceRim",
] as const;

type Field = (typeof FIELDS)[number];
type FaceFlags = Record<Field, boolean>;

export const supportShapesModule = createShapeModule(
  "block.support-shapes",
  ["topFaceFull", "bottomFaceFull", "sideFaceFull", "topFaceCenter", "bottomFaceCenter", "topFaceRim"],
  (row, ctx, { candidate, props }, { sources, evaluator, schemaCache, warnOnce }) => {
    const className = candidate.className ?? "";
    const internal = candidate.className ? sources.internalName(candidate.className) : undefined;
    if (!internal) {
      for (const field of FIELDS) row[field] = false;
      return;
    }

    // The default support shape is the collision shape, so a no-collision block with neither
    // override is empty; evaluating it would only hit evaluator gaps in getShape.
    if (
      !props.hasCollision &&
      !ctx.classHierarchy.overridesMethod(className, "getBlockSupportShape") &&
      !ctx.classHierarchy.overridesMethod(className, "getCollisionShape")
    ) {
      for (const field of FIELDS) row[field] = false;
      return;
    }

    const schema = getCachedSchema(schemaCache, sources, internal);
    if (candidate.blockId.includes("shulker_box")) {
      // Shulker boxes have no open block state; the block entity changes the support shape too.
      const { schema: pseudo, base, facings } = shulkerPseudoSchema(schema);
      const rows: Array<{ state: BlockStateValues; value: FaceFlags }> = [];
      for (const facing of facings) {
        for (const isOpen of ["false", "true"]) {
          rows.push({
            state: { values: new Map(base).set("facing", facing).set("open", isOpen) },
            value: flagsFor(isOpen === "false" ? block() : shulkerOpenSupportShape(facing)),
          });
        }
      }
      applyFaceFields(row, rows, pseudo);
      return;
    }
    const evaluate = (state: BlockStateValues): FaceFlags =>
      flagsFor(supportShape(candidate, schema, state, evaluator));

    let rows: Array<{ state: BlockStateValues; value: FaceFlags }> = [];
    try {
      let names = new Set<string>();
      let states = [defaultState(schema)];
      for (;;) {
        rows = states.map(state => ({ state, value: evaluate(state) }));
        const reads = evaluator.readStatePropertiesFor(candidate);
        if (reads.size === names.size) break;
        names = new Set(reads);
        states = enumerateStatesFor(schema, names);
      }
    } catch (error) {
      if (!(error instanceof UnsupportedShape)) throw error;
      warnOnce(
        `support-shapes:${internal}`,
        `block.support-shapes: ${className} support shape could not be evaluated; falling back to ${
          props.canOcclude ? "a full block" : "an empty shape"
        } (${error.message})`,
      );
      const flags = flagsFor(props.canOcclude ? block() : empty());
      for (const field of FIELDS) row[field] = flags[field];
      return;
    }

    applyFaceFields(row, rows, schema);
  },
);

function applyFaceFields(
  row: BlockData,
  rows: Array<{ state: BlockStateValues; value: FaceFlags }>,
  schema: StateSchema,
): void {
  const order = (name: string) => schema.properties.findIndex(property => property.name === name);
  for (const field of FIELDS) {
    const entries = rows.map(({ state, value }) => ({ values: new Map(state.values), value: value[field] }));
    row[field] = collapseEquivalentValues(
      buildConditionalMap(entries, { order }),
      canonicalStateValue,
    ) as ConditionalBoolean;
  }
}

function supportShape(
  candidate: BlockCandidate,
  schema: StateSchema,
  state: BlockStateValues,
  evaluator: ShapeEvaluator,
): VoxelShape {
  return evaluator.shape(candidate, schema, state, "getBlockSupportShape");
}

function flagsFor(shape: VoxelShape): FaceFlags {
  return {
    topFaceFull: hasFullFace(shape, "up"),
    bottomFaceFull: hasFullFace(shape, "down"),
    sideFaceFull: hasFullFace(shape, "north"),
    topFaceCenter: hasCenterSquare(shape, "up"),
    bottomFaceCenter: hasCenterSquare(shape, "down"),
    topFaceRim: hasRim(shape, "up"),
  };
}

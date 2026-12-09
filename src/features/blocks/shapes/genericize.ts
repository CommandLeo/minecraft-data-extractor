import type { BlockData, CollisionExtent, CollisionExtentValue, ConditionalBoolean } from "#types/block";

import type { CollisionContextKind } from "./collision-context.ts";
import { buildConditionalMap, collapseEquivalentValues, type ConditionalEntry } from "./conditions.ts";
import { HORIZONTAL_DIRECTIONS, canonicalStateValue } from "./directions.ts";
import type { Measurements } from "./measure.ts";
import type { BlockStateValues, StateSchema } from "./state.ts";

export interface MeasuredState {
  state: BlockStateValues;
  measure: Measurements;
  context?: CollisionContextKind;
}

const FIELD_NAMES = [
  "outerCollisionSide",
  "outerCollisionTop",
  "outerCollisionBottom",
  "collisionSide",
  "collisionTop",
  "collisionBottom",
] as const;

type FieldName = (typeof FIELD_NAMES)[number];

const SHAPE_FLAGS = [
  { field: "fullCube", value: (measure: Measurements) => measure.fullCube, directional: false },
  { field: "topFaceCollision", value: (measure: Measurements) => measure.faces.up, directional: false },
  { field: "bottomFaceCollision", value: (measure: Measurements) => measure.faces.down, directional: false },
  { field: "sideFaceCollision", value: (measure: Measurements) => measure.faces.north, directional: true },
] as const;

export function buildCollisionFields(schema: StateSchema, entries: MeasuredState[]): Partial<BlockData> {
  const result: Partial<BlockData> = {};
  const fields = result as Record<string, CollisionExtentValue>;

  // Conditions are the same for every field; build them once per state.
  const components = entries.map(entry => componentsFor(entry.state, schema, entry.context));
  const order = (name: string) => propertyPosition(name, schema);

  const collisionRows: ConditionalEntry<boolean>[] = components.map((component, index) => ({
    values: component,
    value: entries[index]!.measure.side !== null,
  }));
  result.hasCollision = collapseEquivalentValues(
    buildConditionalMap(collisionRows, { merge: values => values.some(Boolean), order }),
    canonicalStateValue,
  );

  const locational = entries.some(entry => entry.measure.locational);
  for (const field of FIELD_NAMES) {
    // Only the side extents depend on a world-position offset; vertical extents remain fixed.
    if (locational && (field === "outerCollisionSide" || field === "collisionSide")) {
      fields[field] = "locational";
      continue;
    }
    const values = entries.map(entry => fieldValue(entry.measure, field));
    const rows: ConditionalEntry<CollisionExtent>[] = components.map((component, index) => ({
      values: component,
      value: values[index]!,
    }));
    fields[field] = buildConditionalMap(rows, { merge: unionValues, order });
  }

  const flags = result as Record<string, unknown>;
  const rawComponents = entries.map(entry => rawComponentsFor(entry.state, schema, entry.context));
  for (const flag of SHAPE_FLAGS) {
    const source = flag.directional ? rawComponents : components;
    const rows: ConditionalEntry<boolean>[] = source.map((component, index) => ({
      values: component,
      value: flag.value(entries[index]!.measure),
    }));
    flags[flag.field] = collapseEquivalentValues(buildConditionalMap(rows, { order }), canonicalStateValue);
  }
  // A shape translated by world position is never a full block.
  if (locational) result.fullCube = false;

  return result;
}

export function buildBooleanField(
  schema: StateSchema,
  entries: readonly { state: BlockStateValues; value: boolean }[],
): ConditionalBoolean {
  const components = entries.map(entry => componentsFor(entry.state, schema));
  const rows: ConditionalEntry<boolean>[] = entries.map((entry, index) => ({
    values: components[index]!,
    value: entry.value,
  }));
  return collapseEquivalentValues(
    buildConditionalMap(rows, { order: name => propertyPosition(name, schema) }),
    canonicalStateValue,
  );
}

function propertyPosition(name: string, schema: StateSchema): number {
  if (name === "context") return -1;
  if (name === "connections") {
    const positions = HORIZONTAL_DIRECTIONS.map(side =>
      schema.properties.findIndex(property => property.name === side),
    ).filter(index => index >= 0);
    return positions.length > 0 ? Math.min(...positions) : 0;
  }
  const index = schema.properties.findIndex(property => property.name === name);
  return index >= 0 ? index : 1000;
}

function unionValues(values: CollisionExtent[]): CollisionExtent {
  const numbers = new Set<number>();
  for (const value of values) {
    if (value === null) continue;
    if (value === "locational") return "locational";
    if (typeof value === "number") numbers.add(value);
    else for (const number of value) numbers.add(number);
  }
  const sorted = [...numbers].toSorted((a, b) => a - b);
  return sorted.length === 0 ? null : sorted.length === 1 ? sorted[0]! : sorted;
}

function componentsFor(
  state: BlockStateValues,
  schema: StateSchema,
  context?: CollisionContextKind,
): Map<string, string> {
  const components = stateComponents(state, schema, context, true);
  applyConnections(components, schema);
  return components;
}

/** Raw state values for shape flags: direction-specific values must not be merged early. */
function rawComponentsFor(
  state: BlockStateValues,
  schema: StateSchema,
  context?: CollisionContextKind,
): Map<string, string> {
  return stateComponents(state, schema, context, false);
}

function stateComponents(
  state: BlockStateValues,
  schema: StateSchema,
  context: CollisionContextKind | undefined,
  canonicalize: boolean,
): Map<string, string> {
  const components = new Map<string, string>();
  if (context) components.set("context", context);
  for (const property of schema.properties) {
    if (schema.ignored.has(property.name)) continue;
    const value = state.values.get(property.name) ?? "";
    components.set(property.name, canonicalize ? canonicalStateValue(property.name, value) : value);
  }
  return components;
}

function applyConnections(components: Map<string, string>, schema: StateSchema): void {
  const sides = HORIZONTAL_DIRECTIONS;
  const sideProperties = sides.map(side => schema.properties.find(property => property.name === side));
  if (sideProperties.some(property => !property)) return;

  const connected: Record<string, boolean> = {};
  for (let i = 0; i < sides.length; i++) {
    const side = sides[i]!;
    const property = sideProperties[i]!;
    const value = components.get(side) ?? "";
    connected[side] = property.kind === "boolean" ? value === "true" : value !== "none";
  }

  const count = sides.filter(side => connected[side]).length;
  const opposite = (connected.north && connected.south) || (connected.east && connected.west);
  const category = count === 0 ? "none" : opposite || count >= 3 ? "opposite" : "single";

  for (const side of sides) components.delete(side);
  components.set("connections", category);
}

function fieldValue(measure: Measurements, field: FieldName): CollisionExtent {
  const value =
    field === "outerCollisionSide"
      ? measure.outerSide
      : field === "outerCollisionTop"
        ? measure.outerTop
        : field === "outerCollisionBottom"
          ? measure.outerBottom
          : field === "collisionSide"
            ? measure.side
            : field === "collisionTop"
              ? measure.top
              : measure.bottom;
  if (value === null) return null;
  return value.length === 1 ? value[0]! : value;
}

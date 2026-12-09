import { box, rotateToFacing, type VoxelShape } from "./shape.ts";
import { defaultState, type StateSchema, type StateProperty } from "./state.ts";

/** The open lid is the closed box extended eight pixels in the facing direction. */
const SHULKER_OPEN_UP = box(0, 0, 0, 16, 24, 16);

/** The open support shape is a one pixel slab on the face opposite the lid. */
const SHULKER_OPEN_SUPPORT = box(0, 0, 0, 16, 1, 16);

export function shulkerOpenShape(facing: string): VoxelShape {
  return rotateToFacing(SHULKER_OPEN_UP, facing);
}

export function shulkerOpenSupportShape(facing: string): VoxelShape {
  return rotateToFacing(SHULKER_OPEN_SUPPORT, facing);
}

/** Shulker boxes have no open block state; the block entity adds it for shape evaluation. */
export function shulkerPseudoSchema(schema: StateSchema): {
  schema: StateSchema;
  base: Map<string, string>;
  facings: string[];
} {
  const open: StateProperty = { name: "open", kind: "boolean", values: ["false", "true"] };
  const pseudo: StateSchema = {
    ...schema,
    properties: [...schema.properties, open],
    byField: new Map(schema.byField).set("OPEN", open),
    // Facing matters for the open lid, unlike most rotation-only properties.
    ignored: new Set([...schema.ignored].filter(name => name !== "facing")),
  };
  return {
    schema: pseudo,
    base: defaultState(schema).values,
    facings: schema.properties.find(property => property.name === "facing")?.values ?? ["up"],
  };
}

/** The value shape of an output property, for documentation and generated schemas. */
export type PropertyKind = "boolean" | "string" | "number" | "string[]" | "number[]" | "object";

export interface PropertyMeta {
  /** Human-facing label. */
  name: string;
  kind: PropertyKind;
  /** Numeric unit such as "seconds", "ticks", "blocks" or "pixels". */
  unit?: string;
  /** The value may be a condition map keyed by block or entity state. */
  conditional?: boolean;
  /** The value contains ids or tags, whose default `minecraft:` namespace may be omitted. */
  ids?: boolean;
  /** The numeric value may be a fixed number, a union of exact values and [min, max] intervals, or a condition map of those. */
  range?: boolean;
  /** String literals the value may take in addition to `kind`, such as `sticky`'s `"partial"`. */
  literals?: readonly string[];
  /** A field owned by an enabled module is always present; an absent value is `null`, or `[]` for array kinds. */
  nullable?: boolean;
}

/** Complete, ordered metadata for every field of a row type, keyed by output field name. */
export type PropertyTable<Row> = Record<keyof Row, PropertyMeta>;

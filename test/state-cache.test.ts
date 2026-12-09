import { describe, expect, test } from "bun:test";

import { parseStateSchema, type ClassSources } from "#features/blocks/shapes/state";

/** A minimal source set that declares one state property for the same class name. */
function sourcesWith(field: string): ClassSources {
  return {
    source: name =>
      name === "test/A" ? `class A { void createBlockStateDefinition(Object b) { b.add(${field}); } }` : undefined,
    internalName: () => undefined,
    header: () => null,
  };
}

describe("state schema cache", () => {
  test("does not reuse a tree parsed from another source set", () => {
    expect(parseStateSchema(sourcesWith("FACING"), "test/A").properties.map(p => p.name)).toEqual(["facing"]);
    expect(parseStateSchema(sourcesWith("AXIS"), "test/A").properties.map(p => p.name)).toEqual(["axis"]);
  });

  test("reuses the schema for the same source set", () => {
    const sources = sourcesWith("FACING");
    expect(parseStateSchema(sources, "test/A")).toBe(parseStateSchema(sources, "test/A"));
  });

  test("reads properties passed as a varargs array literal", () => {
    const sources: ClassSources = {
      source: name =>
        name === "test/A"
          ? `class A { void createBlockStateDefinition(Object b) { b.add(new Property[]{FACING, AXIS}); } }`
          : undefined,
      internalName: () => undefined,
      header: () => null,
    };
    expect(parseStateSchema(sources, "test/A").properties.map(p => p.name)).toEqual(["facing", "axis"]);
  });
});

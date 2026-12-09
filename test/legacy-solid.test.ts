import { describe, expect, test } from "bun:test";

import { computeLegacySolid } from "#features/blocks/shapes/legacy-solid";
import type { Measurements, ShapeBounds } from "#features/blocks/shapes/measure";
import type { EvaluatedBlockProperties } from "#types/block";

function props(overrides: Partial<EvaluatedBlockProperties>): EvaluatedBlockProperties {
  return {
    forceSolidOn: false,
    forceSolidOff: false,
    dynamicShape: false,
    ...overrides,
  } as EvaluatedBlockProperties;
}

function measurement(bounds: ShapeBounds | null): Measurements {
  return {
    locational: false,
    outerSide: null,
    outerTop: null,
    outerBottom: null,
    side: null,
    top: null,
    bottom: null,
    bounds,
    fullCube: false,
    faces: { down: false, up: false, north: false, south: false, west: false, east: false },
  };
}

describe("legacy solid", () => {
  test("forceSolidOn wins over every shape rule", () => {
    expect(computeLegacySolid(props({ forceSolidOn: true }), measurement(null))).toBe(true);
  });

  test("forceSolidOff, dynamic shapes and empty shapes are not solid", () => {
    expect(computeLegacySolid(props({ forceSolidOff: true }), measurement({ x: 1, y: 1, z: 1 }))).toBe(false);
    expect(computeLegacySolid(props({ dynamicShape: true }), measurement({ x: 1, y: 1, z: 1 }))).toBe(false);
    expect(computeLegacySolid(props({}), measurement(null))).toBe(false);
  });

  test("uses the vanilla average-size and height thresholds", () => {
    expect(computeLegacySolid(props({}), measurement({ x: 1, y: 0.5, z: 1 }))).toBe(true);
    expect(computeLegacySolid(props({}), measurement({ x: 0.5, y: 1, z: 0.5 }))).toBe(true);
    expect(computeLegacySolid(props({}), measurement({ x: 1, y: 0.05, z: 1 }))).toBe(false);
    expect(computeLegacySolid(props({}), measurement({ x: 0.25, y: 0.5, z: 0.25 }))).toBe(false);
  });
});

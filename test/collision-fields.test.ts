import { describe, expect, test } from "bun:test";

import { buildCollisionFields } from "#features/blocks/shapes/genericize";
import type { Measurements } from "#features/blocks/shapes/measure";
import type { BlockStateValues, StateSchema } from "#features/blocks/shapes/state";

function schema(properties: StateSchema["properties"], ignored: string[] = []): StateSchema {
  return {
    properties,
    byField: new Map(properties.map(property => [property.name.toUpperCase(), property])),
    defaults: new Map(properties.map(property => [property.name, property.values[0]!])),
    ignored: new Set(ignored),
  };
}

function state(values: Record<string, string>): BlockStateValues {
  return { values: new Map(Object.entries(values)) };
}

function measurement(partial: Partial<Measurements>): Measurements {
  return {
    locational: false,
    outerSide: null,
    outerTop: null,
    outerBottom: null,
    side: null,
    top: null,
    bottom: null,
    bounds: null,
    fullCube: false,
    faces: { down: false, up: false, north: false, south: false, west: false, east: false },
    ...partial,
  };
}

function verticalFaces(up: boolean, down: boolean): Measurements["faces"] {
  return { down, up, north: false, south: false, west: false, east: false };
}

function facingFaces(north: boolean): Measurements["faces"] {
  return { down: false, up: false, north, south: false, west: false, east: false };
}

describe("collision fields", () => {
  test("slab maps only the fields that change", () => {
    const slabSchema = schema([{ name: "type", kind: "enum", values: ["bottom", "top", "double"] }]);
    const result = buildCollisionFields(slabSchema, [
      {
        state: state({ type: "bottom" }),
        measure: measurement({
          outerSide: [16],
          outerTop: [8],
          outerBottom: [16],
          side: [0, 16],
          top: [8],
          bottom: [0],
        }),
      },
      {
        state: state({ type: "top" }),
        measure: measurement({
          outerSide: [16],
          outerTop: [16],
          outerBottom: [8],
          side: [0, 16],
          top: [16],
          bottom: [8],
        }),
      },
      {
        state: state({ type: "double" }),
        measure: measurement({
          outerSide: [16],
          outerTop: [16],
          outerBottom: [16],
          side: [0, 16],
          top: [16],
          bottom: [0],
        }),
      },
    ]);

    expect(result.outerCollisionSide).toBe(16);
    expect(result.outerCollisionTop).toEqual({
      "type=bottom": 8,
      "type=top": 16,
      "type=double": 16,
    });
    expect(result.outerCollisionBottom).toEqual({
      "type=bottom": 16,
      "type=top": 8,
      "type=double": 16,
    });
  });

  test("collapses pipe connections for every collision field", () => {
    const pipeSchema = schema([
      { name: "north", kind: "boolean", values: ["false", "true"] },
      { name: "east", kind: "boolean", values: ["false", "true"] },
      { name: "south", kind: "boolean", values: ["false", "true"] },
      { name: "west", kind: "boolean", values: ["false", "true"] },
    ]);
    const result = buildCollisionFields(pipeSchema, [
      {
        state: state({ north: "false", east: "false", south: "false", west: "false" }),
        measure: measurement({ outerSide: [9], side: [7, 9] }),
      },
      {
        state: state({ north: "true", east: "false", south: "false", west: "false" }),
        measure: measurement({ outerSide: [9, 16], side: [0, 7, 8, 9] }),
      },
      {
        state: state({ north: "true", east: "false", south: "true", west: "false" }),
        measure: measurement({ outerSide: [9, 16], side: [0, 7, 8, 9, 16] }),
      },
    ]);

    expect(result.outerCollisionSide).toEqual({
      "connections=none": 9,
      "connections=single": [9, 16],
      "connections=opposite": [9, 16],
    });
    expect(result.collisionSide).toEqual({
      "connections=none": [7, 9],
      "connections=single": [0, 7, 8, 9],
      "connections=opposite": [0, 7, 8, 9, 16],
    });
  });

  test("unions shapes across ignored rotation properties", () => {
    const rotationSchema = schema(
      [
        { name: "facing", kind: "enum", values: ["north", "south"] },
        { name: "extended", kind: "boolean", values: ["false", "true"] },
      ],
      ["facing"],
    );
    const result = buildCollisionFields(rotationSchema, [
      {
        state: state({ facing: "north", extended: "false" }),
        measure: measurement({ outerSide: [16], side: [0, 16] }),
      },
      {
        state: state({ facing: "north", extended: "true" }),
        measure: measurement({ outerSide: [12, 16], side: [0, 4, 16] }),
      },
      {
        state: state({ facing: "south", extended: "true" }),
        measure: measurement({ outerSide: [12, 16], side: [0, 12, 16] }),
      },
    ]);

    expect(result.collisionSide).toEqual({
      "extended=false": [0, 16],
      "extended=true": [0, 4, 12, 16],
    });
  });

  test("groups horizontal facing values as sideways", () => {
    const facingSchema = schema([{ name: "facing", kind: "enum", values: ["north", "south", "up"] }]);
    const result = buildCollisionFields(facingSchema, [
      {
        state: state({ facing: "north" }),
        measure: measurement({ side: [0, 4, 16] }),
      },
      {
        state: state({ facing: "south" }),
        measure: measurement({ side: [0, 12, 16] }),
      },
      {
        state: state({ facing: "up" }),
        measure: measurement({ side: [0, 16] }),
      },
    ]);

    expect(result.collisionSide).toEqual({
      "facing=sideways": [0, 4, 12, 16],
      "facing=up": [0, 16],
    });
  });

  test("keeps vertical placement properties like half", () => {
    const trapdoorSchema = schema([
      { name: "open", kind: "boolean", values: ["false", "true"] },
      { name: "half", kind: "enum", values: ["bottom", "top"] },
    ]);
    const result = buildCollisionFields(trapdoorSchema, [
      {
        state: state({ open: "false", half: "bottom" }),
        measure: measurement({ outerTop: [3], outerBottom: [16], top: [3], bottom: [0] }),
      },
      {
        state: state({ open: "false", half: "top" }),
        measure: measurement({ outerTop: [16], outerBottom: [3], top: [16], bottom: [13] }),
      },
      {
        state: state({ open: "true", half: "bottom" }),
        measure: measurement({ outerTop: [16], outerBottom: [16], top: [16], bottom: [0] }),
      },
      {
        state: state({ open: "true", half: "top" }),
        measure: measurement({ outerTop: [16], outerBottom: [16], top: [16], bottom: [0] }),
      },
    ]);

    expect(result.collisionTop).toEqual({
      "open=false": { "half=bottom": 3, "half=top": 16 },
      "open=true": 16,
    });
    expect(result.collisionBottom).toEqual({
      "open=false": { "half=bottom": 0, "half=top": 13 },
      "open=true": 0,
    });
  });

  test("locational only makes the side extents offset-dependent", () => {
    const result = buildCollisionFields(schema([]), [
      {
        state: state({}),
        measure: measurement({
          locational: true,
          outerSide: [16],
          outerTop: [16],
          outerBottom: [16],
          top: [16],
          bottom: [0],
        }),
      },
    ]);
    expect(result.outerCollisionSide).toBe("locational");
    expect(result.collisionSide).toBe("locational");
    expect(result.collisionTop).toBe(16);
    expect(result.collisionBottom).toBe(0);
  });

  test("shape flags follow the collision measurements", () => {
    const slabSchema = schema([{ name: "type", kind: "enum", values: ["bottom", "top", "double"] }]);
    const result = buildCollisionFields(slabSchema, [
      { state: state({ type: "bottom" }), measure: measurement({ faces: verticalFaces(false, true) }) },
      { state: state({ type: "top" }), measure: measurement({ faces: verticalFaces(true, false) }) },
      { state: state({ type: "double" }), measure: measurement({ fullCube: true, faces: verticalFaces(true, true) }) },
    ]);

    expect(result.fullCube).toEqual({ "type=bottom": false, "type=top": false, "type=double": true });
    expect(result.topFaceCollision).toEqual({ "type=bottom": false, "type=top": true, "type=double": true });
    expect(result.bottomFaceCollision).toEqual({ "type=bottom": true, "type=top": false, "type=double": true });
  });

  test("locational shapes keep vertical and face flags", () => {
    const result = buildCollisionFields(schema([]), [
      {
        state: state({}),
        measure: measurement({
          locational: true,
          fullCube: true,
          faces: { down: true, up: true, north: true, south: true, west: true, east: true },
        }),
      },
    ]);
    expect(result.fullCube).toBe(false);
    expect(result.topFaceCollision).toBe(true);
    expect(result.bottomFaceCollision).toBe(true);
    expect(result.sideFaceCollision).toBe(true);
  });

  test("side collision keeps facing when the north face differs", () => {
    const facingSchema = schema([{ name: "facing", kind: "enum", values: ["north", "east"] }]);
    const result = buildCollisionFields(facingSchema, [
      { state: state({ facing: "north" }), measure: measurement({ faces: facingFaces(true) }) },
      { state: state({ facing: "east" }), measure: measurement({ faces: facingFaces(false) }) },
    ]);

    expect(result.sideFaceCollision).toEqual({ "facing=north": true, "facing=east": false });
  });

  test("hasCollision follows the evaluated shape", () => {
    const layerSchema = schema([{ name: "layers", kind: "enum", values: ["1", "2"] }]);
    const result = buildCollisionFields(layerSchema, [
      { state: state({ layers: "1" }), measure: measurement({}) },
      { state: state({ layers: "2" }), measure: measurement({ side: [0, 16], top: [2], bottom: [0] }) },
    ]);

    expect(result.hasCollision).toEqual({ "layers=1": false, "layers=2": true });
  });

  test("hasCollision collapses uniform shapes and merges canonical directions", () => {
    const facingSchema = schema([{ name: "facing", kind: "enum", values: ["north", "south", "up"] }]);
    const result = buildCollisionFields(facingSchema, [
      { state: state({ facing: "north" }), measure: measurement({}) },
      { state: state({ facing: "south" }), measure: measurement({}) },
      { state: state({ facing: "up" }), measure: measurement({ side: [0, 16] }) },
    ]);

    expect(result.hasCollision).toEqual({ "facing=sideways": false, "facing=up": true });
    expect(
      buildCollisionFields(facingSchema, [
        { state: state({ facing: "north" }), measure: measurement({ side: [0, 16] }) },
        { state: state({ facing: "south" }), measure: measurement({ side: [0, 16] }) },
        { state: state({ facing: "up" }), measure: measurement({ side: [0, 16] }) },
      ]).hasCollision,
    ).toBe(true);
  });

  test("locational shapes report hasCollision", () => {
    const result = buildCollisionFields(schema([]), [
      { state: state({}), measure: measurement({ locational: true, side: [0, 16] }) },
    ]);

    expect(result.hasCollision).toBe(true);
  });
});

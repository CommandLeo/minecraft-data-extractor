import { describe, expect, test } from "bun:test";

import { measureShape } from "#features/blocks/shapes/measure";
import {
  block,
  box,
  boxZ,
  column,
  cube,
  hasCenterSquare,
  hasFullFace,
  hasRim,
  isFullShape,
  occludesUpFace,
  rotateAllAxis,
  rotateToFacing,
  shapeJoin,
  shapeSubtract,
  touchesFace,
  type VoxelShape,
} from "#features/blocks/shapes/shape";
import { shulkerOpenShape, shulkerOpenSupportShape } from "#features/blocks/shapes/shulker";

describe("shape rotation", () => {
  test("rotates an upward shape to each facing", () => {
    const up = box(0, 0, 0, 16, 24, 16);
    expect(rotateToFacing(up, "up")).toEqual(up);
    expect(rotateToFacing(up, "down")).toEqual(box(0, -8, 0, 16, 16, 16));
    expect(rotateToFacing(up, "north")).toEqual(box(0, 0, -8, 16, 16, 16));
    expect(rotateToFacing(up, "south")).toEqual(box(0, 0, 0, 16, 16, 24));
    expect(rotateToFacing(up, "east")).toEqual(box(0, 0, 0, 24, 16, 16));
    expect(rotateToFacing(up, "west")).toEqual(box(-8, 0, 0, 16, 16, 16));
  });
});

describe("shape measurement", () => {
  test("full block", () => {
    expect(measureShape(block())).toEqual({
      locational: false,
      outerSide: [16],
      outerTop: [16],
      outerBottom: [16],
      side: [0, 16],
      top: [16],
      bottom: [0],
      bounds: { x: 1, y: 1, z: 1 },
      fullCube: true,
      faces: { down: true, up: true, north: true, south: true, west: true, east: true },
    });
  });

  test("bottom and top slabs", () => {
    const bottom = box(0, 0, 0, 16, 8, 16);
    expect(measureShape(bottom)).toMatchObject({
      outerSide: [16],
      outerTop: [8],
      outerBottom: [16],
      side: [0, 16],
      top: [8],
      bottom: [0],
    });

    const top = box(0, 8, 0, 16, 16, 16);
    expect(measureShape(top)).toMatchObject({
      outerSide: [16],
      outerTop: [16],
      outerBottom: [8],
      top: [16],
      bottom: [8],
    });
  });

  test("stairs have two side and top sizes", () => {
    const shape: VoxelShape = {
      boxes: [
        { minX: 0, minY: 0, minZ: 0, maxX: 16, maxY: 8, maxZ: 16 },
        { minX: 8, minY: 8, minZ: 0, maxX: 16, maxY: 16, maxZ: 16 },
      ],
    };
    expect(measureShape(shape)).toMatchObject({
      outerSide: [8, 16],
      outerTop: [8, 16],
      outerBottom: [16],
      side: [0, 8, 16],
      top: [8, 16],
      bottom: [0, 8],
    });
  });

  test("centered pane gives the approach depth", () => {
    const shape = box(7, 0, 7, 9, 16, 9);
    expect(measureShape(shape)).toMatchObject({
      outerSide: [9],
      outerTop: [16],
      outerBottom: [16],
      side: [7, 9],
      top: [16],
      bottom: [0],
    });
  });

  test("composter hole is visible from the top", () => {
    const hole = column(12, 2, 16);
    const shape = shapeSubtract(block(), hole);
    expect(measureShape(shape)).toMatchObject({
      outerSide: [16],
      outerTop: [2, 16],
      outerBottom: [16],
      side: [0, 2, 14, 16],
      top: [2, 16],
      bottom: [0, 2],
    });
  });

  test("chain axes rotate", () => {
    const alongZ = cube(3, 3, 16);
    const axes = rotateAllAxis(alongZ);
    expect(measureShape(axes.get("x")!)).toMatchObject({
      outerSide: [9.5, 16],
      outerTop: [9.5],
      outerBottom: [9.5],
      side: [0, 6.5, 9.5, 16],
      top: [9.5],
      bottom: [6.5],
    });
    expect(measureShape(axes.get("y")!)).toMatchObject({
      outerSide: [9.5],
      outerTop: [16],
      outerBottom: [16],
      side: [6.5, 9.5],
      top: [16],
      bottom: [0],
    });
  });

  test("join ONLY_FIRST subtracts the hole", () => {
    const shape = shapeJoin(block(), column(12, 2, 16), "ONLY_FIRST");
    expect(shape.boxes.length).toBeGreaterThan(1);
    expect(measureShape(shape)).toMatchObject({
      outerSide: [16],
      outerTop: [2, 16],
      outerBottom: [16],
      side: [0, 2, 14, 16],
      top: [2, 16],
      bottom: [0, 2],
    });
  });

  test("boxZ five-argument form keeps the axis ranges straight", () => {
    const shape = boxZ(4, 0, 24, 0, 8);
    expect(shape.boxes[0]).toEqual({ minX: 6, minY: 0, minZ: 0, maxX: 10, maxY: 24, maxZ: 8 });
  });

  test("full and upward face occlusion", () => {
    expect(isFullShape(block())).toBe(true);
    expect(isFullShape(box(0, 0, 0, 16, 8, 16))).toBe(false);
    expect(occludesUpFace(box(0, 0, 0, 16, 8, 16))).toBe(true);
    expect(occludesUpFace(box(0, 8, 0, 16, 16, 16))).toBe(false);
  });
});

describe("face regions", () => {
  const rim = shapeSubtract(block(), column(12, 2, 16));
  const post = box(7, 0, 7, 9, 16, 9);

  test("full faces cover every region", () => {
    expect(hasFullFace(block(), "up")).toBe(true);
    expect(hasCenterSquare(block(), "down")).toBe(true);
    expect(hasRim(block(), "up")).toBe(true);
  });

  test("a cauldron rim covers the ring but not the center", () => {
    expect(hasFullFace(rim, "up")).toBe(false);
    expect(hasRim(rim, "up")).toBe(true);
    expect(hasCenterSquare(rim, "up")).toBe(false);
  });

  test("a fence post covers the center but not the rim", () => {
    expect(hasCenterSquare(post, "up")).toBe(true);
    expect(hasRim(post, "up")).toBe(false);
  });

  test("face touches follow the boundary plane", () => {
    const bottomSlab = box(0, 0, 0, 16, 8, 16);
    expect(touchesFace(bottomSlab, "down")).toBe(true);
    expect(touchesFace(bottomSlab, "up")).toBe(false);
    expect(touchesFace(bottomSlab, "north")).toBe(true);
    expect(touchesFace(box(0, 8, 0, 16, 16, 16), "up")).toBe(true);
    expect(touchesFace(box(0, 8, 0, 16, 16, 16), "down")).toBe(false);
    expect(touchesFace({ boxes: [] }, "up")).toBe(false);
  });

  test("a shulker lid leaves only the extending face incomplete", () => {
    expect(hasFullFace(shulkerOpenShape("up"), "up")).toBe(false);
    expect(hasFullFace(shulkerOpenShape("up"), "north")).toBe(true);
    expect(hasFullFace(shulkerOpenShape("north"), "north")).toBe(false);
    expect(hasFullFace(shulkerOpenShape("north"), "up")).toBe(true);
    expect(hasFullFace(block(), "up")).toBe(true);
  });

  test("an open shulker only supports the face opposite the lid", () => {
    const up = shulkerOpenSupportShape("up");
    expect(hasFullFace(up, "down")).toBe(true);
    expect(hasFullFace(up, "up")).toBe(false);
    const east = shulkerOpenSupportShape("east");
    expect(hasFullFace(east, "west")).toBe(true);
    expect(hasFullFace(east, "up")).toBe(false);
    expect(hasFullFace(east, "east")).toBe(false);
  });

  test("side faces are direction-specific", () => {
    const northHalf = box(0, 0, 0, 16, 16, 8);
    expect(hasFullFace(northHalf, "north")).toBe(true);
    expect(hasFullFace(northHalf, "south")).toBe(false);
  });

  test("measurement exposes fullCube and face touches", () => {
    expect(measureShape(block())).toMatchObject({
      fullCube: true,
      faces: { down: true, up: true, north: true, south: true, west: true, east: true },
    });
    expect(measureShape(box(0, 0, 0, 16, 8, 16))).toMatchObject({
      fullCube: false,
      faces: { down: true, up: false, north: true, south: true, west: true, east: true },
    });
  });
});

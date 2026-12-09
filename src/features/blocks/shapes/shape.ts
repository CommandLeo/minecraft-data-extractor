import type { HorizontalDirection } from "./directions.ts";

export interface Box {
  minX: number;
  minY: number;
  minZ: number;
  maxX: number;
  maxY: number;
  maxZ: number;
}

export interface VoxelShape {
  boxes: Box[];
  /** True when the shape is translated by world coordinates. */
  locational?: boolean;
}

const EPS = 1e-7;

export function box(minX: number, minY: number, minZ: number, maxX: number, maxY: number, maxZ: number): VoxelShape {
  if (maxX - minX < EPS || maxY - minY < EPS || maxZ - minZ < EPS) return empty();
  return { boxes: [{ minX, minY, minZ, maxX, maxY, maxZ }] };
}

export function empty(): VoxelShape {
  return { boxes: [] };
}

export function block(): VoxelShape {
  return box(0, 0, 0, 16, 16, 16);
}

export function isFullShape(shape: VoxelShape): boolean {
  return shape.boxes.some(
    b =>
      Math.abs(b.minX) <= EPS &&
      Math.abs(b.minY) <= EPS &&
      Math.abs(b.minZ) <= EPS &&
      Math.abs(b.maxX - 16) <= EPS &&
      Math.abs(b.maxY - 16) <= EPS &&
      Math.abs(b.maxZ - 16) <= EPS,
  );
}

/** The upward face is fully covered by boxes touching the bottom of the block. */
export function occludesUpFace(shape: VoxelShape): boolean {
  return shape.boxes.some(
    b =>
      Math.abs(b.minY) <= EPS &&
      Math.abs(b.minX) <= EPS &&
      Math.abs(b.minZ) <= EPS &&
      Math.abs(b.maxX - 16) <= EPS &&
      Math.abs(b.maxZ - 16) <= EPS,
  );
}

type Axis = "x" | "y" | "z";
const MIN_COORD: Record<Axis, keyof Box> = { x: "minX", y: "minY", z: "minZ" };
const MAX_COORD: Record<Axis, keyof Box> = { x: "maxX", y: "maxY", z: "maxZ" };

type BlockFace = HorizontalDirection | "up" | "down";

const FACE_AXIS: Record<BlockFace, Axis> = {
  down: "y",
  up: "y",
  north: "z",
  south: "z",
  west: "x",
  east: "x",
};

const FACE_POSITIVE: Record<BlockFace, boolean> = {
  down: false,
  up: true,
  north: false,
  south: true,
  west: false,
  east: true,
};

function faceAxes(face: BlockFace): [Axis, Axis] {
  const axis = FACE_AXIS[face];
  return axis === "x" ? ["y", "z"] : axis === "y" ? ["x", "z"] : ["x", "y"];
}

function faceBoxes(shape: VoxelShape, face: BlockFace): Box[] {
  const axis = FACE_AXIS[face];
  const boundary = FACE_POSITIVE[face] ? 16 : 0;
  return shape.boxes.filter(
    part => Math.abs((FACE_POSITIVE[face] ? part[MAX_COORD[axis]] : part[MIN_COORD[axis]]) - boundary) <= EPS,
  );
}

/** Whether any box touches the face's boundary plane. */
export function touchesFace(shape: VoxelShape, face: BlockFace): boolean {
  const axis = FACE_AXIS[face];
  const boundary = FACE_POSITIVE[face] ? 16 : 0;
  return shape.boxes.some(
    part => Math.abs((FACE_POSITIVE[face] ? part[MAX_COORD[axis]] : part[MIN_COORD[axis]]) - boundary) <= EPS,
  );
}

/** The face at the block boundary is fully covered, matching Block.isFaceFull. */
export function hasFullFace(shape: VoxelShape, face: BlockFace): boolean {
  return coversFaceRegion(shape, face, 0, 16, 0, 16);
}

function coversFaceRegion(
  shape: VoxelShape,
  face: BlockFace,
  uMin: number,
  uMax: number,
  vMin: number,
  vMax: number,
): boolean {
  const onFace = faceBoxes(shape, face);
  if (onFace.length === 0) return false;
  const [u, v] = faceAxes(face);
  return coversRegion(onFace, u, v, uMin, uMax, vMin, vMax);
}

/** The face contains a 2x2 square at its center. */
export function hasCenterSquare(shape: VoxelShape, face: BlockFace): boolean {
  return coversFaceRegion(shape, face, 7, 9, 7, 9);
}

/** The face contains a 2 pixel wide ring around its edge. */
export function hasRim(shape: VoxelShape, face: BlockFace): boolean {
  return (
    coversFaceRegion(shape, face, 0, 2, 0, 16) &&
    coversFaceRegion(shape, face, 14, 16, 0, 16) &&
    coversFaceRegion(shape, face, 2, 14, 0, 2) &&
    coversFaceRegion(shape, face, 2, 14, 14, 16)
  );
}

function addBreakpoint(set: Set<number>, value: number, min: number, max: number): void {
  if (value > min && value < max) set.add(value);
}

function coversRegion(boxes: Box[], u: Axis, v: Axis, uMin: number, uMax: number, vMin: number, vMax: number): boolean {
  const us = new Set<number>([uMin, uMax]);
  const vs = new Set<number>([vMin, vMax]);
  for (const part of boxes) {
    addBreakpoint(us, part[MIN_COORD[u]], uMin, uMax);
    addBreakpoint(us, part[MAX_COORD[u]], uMin, uMax);
    addBreakpoint(vs, part[MIN_COORD[v]], vMin, vMax);
    addBreakpoint(vs, part[MAX_COORD[v]], vMin, vMax);
  }
  const sortedU = [...us].toSorted((a, b) => a - b);
  const sortedV = [...vs].toSorted((a, b) => a - b);
  for (let i = 0; i < sortedU.length - 1; i++) {
    for (let j = 0; j < sortedV.length - 1; j++) {
      const uMid = (sortedU[i]! + sortedU[i + 1]!) / 2;
      const vMid = (sortedV[j]! + sortedV[j + 1]!) / 2;
      const covered = boxes.some(
        part =>
          uMid > part[MIN_COORD[u]] + EPS &&
          uMid < part[MAX_COORD[u]] - EPS &&
          vMid > part[MIN_COORD[v]] + EPS &&
          vMid < part[MAX_COORD[v]] - EPS,
      );
      if (!covered) return false;
    }
  }
  return true;
}

export function column(sizeXZ: number, minY: number, maxY: number): VoxelShape;
export function column(sizeX: number, sizeZ: number, minY: number, maxY: number): VoxelShape;
export function column(a: number, b: number, c: number, d?: number): VoxelShape {
  const [sizeX, sizeZ, minY, maxY] = d === undefined ? [a, a, b, c] : [a, b, c, d];
  return box(8 - sizeX / 2, minY, 8 - sizeZ / 2, 8 + sizeX / 2, maxY, 8 + sizeZ / 2);
}

export function cube(size: number): VoxelShape;
export function cube(sizeX: number, sizeY: number, sizeZ: number): VoxelShape;
export function cube(a: number, b?: number, c?: number): VoxelShape {
  const [sizeX, sizeY, sizeZ] = b === undefined ? [a, a, a] : [a, b, c!];
  return column(sizeX, sizeZ, 8 - sizeY / 2, 8 + sizeY / 2);
}

export function boxZ(sizeXY: number, minZ: number, maxZ: number): VoxelShape;
export function boxZ(sizeX: number, sizeY: number, minZ: number, maxZ: number): VoxelShape;
export function boxZ(sizeX: number, minY: number, maxY: number, minZ: number, maxZ: number): VoxelShape;
export function boxZ(a: number, b: number, c: number, d?: number, e?: number): VoxelShape {
  if (e === undefined && d === undefined) {
    return box(8 - a / 2, 0, b, 8 + a / 2, 16, c);
  }
  if (e === undefined) {
    return box(8 - a / 2, 8 - b / 2, c, 8 + a / 2, 8 + b / 2, d!);
  }
  return box(8 - a / 2, b, d!, 8 + a / 2, c, e);
}

export function shapeUnion(first: VoxelShape, second: VoxelShape): VoxelShape {
  return { boxes: [...first.boxes, ...second.boxes], locational: first.locational || second.locational };
}

function shapeIntersection(first: VoxelShape, second: VoxelShape): VoxelShape {
  const boxes: Box[] = [];
  for (const a of first.boxes) {
    for (const b of second.boxes) {
      const minX = Math.max(a.minX, b.minX);
      const minY = Math.max(a.minY, b.minY);
      const minZ = Math.max(a.minZ, b.minZ);
      const maxX = Math.min(a.maxX, b.maxX);
      const maxY = Math.min(a.maxY, b.maxY);
      const maxZ = Math.min(a.maxZ, b.maxZ);
      if (maxX - minX > EPS && maxY - minY > EPS && maxZ - minZ > EPS) {
        boxes.push({ minX, minY, minZ, maxX, maxY, maxZ });
      }
    }
  }
  return { boxes, locational: first.locational || second.locational };
}

export function shapeSubtract(first: VoxelShape, second: VoxelShape): VoxelShape {
  let boxes = [...first.boxes];
  for (const cutter of second.boxes) {
    boxes = boxes.flatMap(current => subtractBox(current, cutter));
  }
  return { boxes, locational: first.locational || second.locational };
}

function subtractBox(source: Box, cutter: Box): Box[] {
  if (
    source.maxX <= cutter.minX + EPS ||
    source.minX >= cutter.maxX - EPS ||
    source.maxY <= cutter.minY + EPS ||
    source.minY >= cutter.maxY - EPS ||
    source.maxZ <= cutter.minZ + EPS ||
    source.minZ >= cutter.maxZ - EPS
  ) {
    return [source];
  }

  const result: Box[] = [];
  const push = (minX: number, minY: number, minZ: number, maxX: number, maxY: number, maxZ: number) => {
    if (maxX - minX > EPS && maxY - minY > EPS && maxZ - minZ > EPS) {
      result.push({ minX, minY, minZ, maxX, maxY, maxZ });
    }
  };

  push(source.minX, source.minY, source.minZ, Math.min(source.maxX, cutter.minX), source.maxY, source.maxZ);
  push(Math.max(source.minX, cutter.maxX), source.minY, source.minZ, source.maxX, source.maxY, source.maxZ);
  const left = Math.max(source.minX, cutter.minX);
  const right = Math.min(source.maxX, cutter.maxX);
  push(left, source.minY, source.minZ, right, Math.min(source.maxY, cutter.minY), source.maxZ);
  push(left, Math.max(source.minY, cutter.maxY), source.minZ, right, source.maxY, source.maxZ);
  const bottom = Math.max(source.minY, cutter.minY);
  const top = Math.min(source.maxY, cutter.maxY);
  push(left, bottom, source.minZ, right, top, Math.min(source.maxZ, cutter.minZ));
  push(left, bottom, Math.max(source.minZ, cutter.maxZ), right, top, source.maxZ);
  return result;
}

export type BooleanOp = "OR" | "AND" | "ONLY_FIRST" | "ONLY_SECOND" | "NOT_SAME" | "FALSE" | "TRUE";

export function shapeJoin(first: VoxelShape, second: VoxelShape, op: BooleanOp): VoxelShape {
  switch (op) {
    case "OR":
      return shapeUnion(first, second);
    case "AND":
      return shapeIntersection(first, second);
    case "ONLY_FIRST":
      return shapeSubtract(first, second);
    case "ONLY_SECOND":
      return shapeSubtract(second, first);
    case "NOT_SAME":
      return shapeUnion(shapeSubtract(first, second), shapeSubtract(second, first));
    default:
      throw new Error(`Unsupported BooleanOp ${op}`);
  }
}

export function moveShape(shape: VoxelShape, dx: number, dy: number, dz: number): VoxelShape {
  if (dx === 0 && dy === 0 && dz === 0) return shape;
  return {
    boxes: shape.boxes.map(b => ({
      minX: b.minX + dx,
      minY: b.minY + dy,
      minZ: b.minZ + dz,
      maxX: b.maxX + dx,
      maxY: b.maxY + dy,
      maxZ: b.maxZ + dz,
    })),
    locational: shape.locational,
  };
}

type Matrix = readonly [number, number, number, number, number, number, number, number, number];

const IDENTITY: Matrix = [1, 0, 0, 0, 1, 0, 0, 0, 1];

function multiply(a: Matrix, b: Matrix): Matrix {
  return [
    a[0] * b[0] + a[1] * b[3] + a[2] * b[6],
    a[0] * b[1] + a[1] * b[4] + a[2] * b[7],
    a[0] * b[2] + a[1] * b[5] + a[2] * b[8],
    a[3] * b[0] + a[4] * b[3] + a[5] * b[6],
    a[3] * b[1] + a[4] * b[4] + a[5] * b[7],
    a[3] * b[2] + a[4] * b[5] + a[5] * b[8],
    a[6] * b[0] + a[7] * b[3] + a[8] * b[6],
    a[6] * b[1] + a[7] * b[4] + a[8] * b[7],
    a[6] * b[2] + a[7] * b[5] + a[8] * b[8],
  ];
}

const ROT_Y_90: Matrix = [0, 0, 1, 0, 1, 0, -1, 0, 0];
const ROT_Y_180: Matrix = [-1, 0, 0, 0, 1, 0, 0, 0, -1];
const ROT_Y_270: Matrix = [0, 0, -1, 0, 1, 0, 1, 0, 0];
const ROT_X_90: Matrix = [1, 0, 0, 0, 0, 1, 0, -1, 0];
const ROT_X_180: Matrix = [1, 0, 0, 0, -1, 0, 0, 0, -1];
const ROT_X_270: Matrix = [1, 0, 0, 0, 0, -1, 0, 1, 0];
const ROT_Z_90: Matrix = [0, -1, 0, 1, 0, 0, 0, 0, 1];
const ROT_Z_270: Matrix = [0, 1, 0, -1, 0, 0, 0, 0, 1];
const INVERT_X: Matrix = [-1, 0, 0, 0, 1, 0, 0, 0, 1];
const INVERT_Y: Matrix = [1, 0, 0, 0, -1, 0, 0, 0, 1];
const INVERT_Z: Matrix = [1, 0, 0, 0, 1, 0, 0, 0, -1];
const INVERSION: Matrix = [-1, 0, 0, 0, -1, 0, 0, 0, -1];

export function matrixForGroup(name: string): Matrix {
  const key = name.replace(/^OctahedralGroup\./, "").replace(/^BLOCK_/, "");
  const table: Record<string, Matrix> = {
    IDENTITY,
    ROT_Y_90,
    ROT_Y_180,
    ROT_Y_270,
    ROT_X_90,
    ROT_X_270,
    ROT_90_Y_POS: ROT_Y_90,
    ROT_90_Y_NEG: ROT_Y_270,
    ROT_180_FACE_XZ: ROT_Y_180,
    ROT_90_X_POS: ROT_X_90,
    ROT_90_X_NEG: ROT_X_270,
    ROT_90_Z_POS: multiply(ROT_X_90, ROT_Y_90),
    ROT_90_Z_NEG: multiply(ROT_X_270, ROT_Y_90),
    ROT_180_FACE_XY: INVERT_Z,
    ROT_180_FACE_YZ: INVERT_X,
    INVERT_X,
    INVERT_Y,
    INVERT_Z,
    INVERSION,
  };
  return table[key] ?? IDENTITY;
}

/** Matrices that rotate an upward-facing shape to each direction. */
const FACING_MATRIX: Record<string, Matrix> = {
  up: IDENTITY,
  down: ROT_X_180,
  north: ROT_X_90,
  south: ROT_X_270,
  east: ROT_Z_270,
  west: ROT_Z_90,
};

export function rotateToFacing(shape: VoxelShape, facing: string): VoxelShape {
  return applyMatrix(shape, FACING_MATRIX[facing] ?? IDENTITY);
}

export function applyMatrix(shape: VoxelShape, matrix: Matrix, centerX = 8, centerY = 8, centerZ = 8): VoxelShape {
  const transform = (x: number, y: number, z: number): [number, number, number] => {
    const cx = x - centerX;
    const cy = y - centerY;
    const cz = z - centerZ;
    return [
      matrix[0] * cx + matrix[1] * cy + matrix[2] * cz + centerX,
      matrix[3] * cx + matrix[4] * cy + matrix[5] * cz + centerY,
      matrix[6] * cx + matrix[7] * cy + matrix[8] * cz + centerZ,
    ];
  };
  const boxes = shape.boxes.map(b => {
    const corners = [
      transform(b.minX, b.minY, b.minZ),
      transform(b.maxX, b.minY, b.minZ),
      transform(b.minX, b.maxY, b.minZ),
      transform(b.minX, b.minY, b.maxZ),
      transform(b.maxX, b.maxY, b.minZ),
      transform(b.maxX, b.minY, b.maxZ),
      transform(b.minX, b.maxY, b.maxZ),
      transform(b.maxX, b.maxY, b.maxZ),
    ];
    return {
      minX: Math.min(...corners.map(c => c[0])),
      minY: Math.min(...corners.map(c => c[1])),
      minZ: Math.min(...corners.map(c => c[2])),
      maxX: Math.max(...corners.map(c => c[0])),
      maxY: Math.max(...corners.map(c => c[1])),
      maxZ: Math.max(...corners.map(c => c[2])),
    };
  });
  return { boxes, locational: shape.locational };
}

function rotateBoxes(shape: VoxelShape, quarterTurns: number): VoxelShape {
  let result = shape;
  for (let i = 0; i < quarterTurns; i++) result = applyMatrix(result, ROT_Y_90);
  return result;
}

function rotateHorizontal(shape: VoxelShape): Map<string, VoxelShape> {
  return new Map([
    ["north", shape],
    ["east", rotateBoxes(shape, 1)],
    ["south", rotateBoxes(shape, 2)],
    ["west", rotateBoxes(shape, 3)],
  ]);
}

export function rotateHorizontalAxis(shape: VoxelShape): Map<string, VoxelShape> {
  return new Map([
    ["z", shape],
    ["x", applyMatrix(shape, ROT_Y_90)],
  ]);
}

export function rotateAllAxis(shape: VoxelShape): Map<string, VoxelShape> {
  return new Map([
    ["z", shape],
    ["x", applyMatrix(shape, ROT_Y_90)],
    ["y", applyMatrix(shape, ROT_X_90)],
  ]);
}

export function rotateAttachFace(shape: VoxelShape): Map<string, Map<string, VoxelShape>> {
  return new Map([
    ["wall", rotateHorizontal(shape)],
    ["floor", rotateHorizontal(applyMatrix(shape, ROT_X_270))],
    ["ceiling", rotateHorizontal(applyMatrix(shape, ROT_X_90))],
  ]);
}

export function shapeMax(shape: VoxelShape, axis: "x" | "y" | "z"): number {
  const key = axis === "x" ? "maxX" : axis === "y" ? "maxY" : "maxZ";
  return shape.boxes.reduce((max, b) => Math.max(max, b[key]), -Infinity);
}

export function shapeMin(shape: VoxelShape, axis: "x" | "y" | "z"): number {
  const key = axis === "x" ? "minX" : axis === "y" ? "minY" : "minZ";
  return shape.boxes.reduce((min, b) => Math.min(min, b[key]), Infinity);
}

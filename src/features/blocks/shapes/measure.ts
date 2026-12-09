import { isFullShape, touchesFace, type Box, type VoxelShape } from "./shape.ts";

interface FaceTouches {
  down: boolean;
  up: boolean;
  north: boolean;
  south: boolean;
  west: boolean;
  east: boolean;
}

export interface ShapeBounds {
  x: number;
  y: number;
  z: number;
}

export interface Measurements {
  locational: boolean;
  outerSide: number[] | null;
  outerTop: number[] | null;
  outerBottom: number[] | null;
  side: number[] | null;
  top: number[] | null;
  bottom: number[] | null;
  bounds: ShapeBounds | null;
  fullCube: boolean;
  faces: FaceTouches;
}

interface Interval {
  min: number;
  max: number;
}

const EPS = 1e-7;
const AXES = ["x", "y", "z"] as const;

type Axis = (typeof AXES)[number];

const byShape = new WeakMap<VoxelShape, Measurements>();
const bySignature = new Map<string, Measurements>();
const MAX_CACHED_MEASUREMENTS = 4096;

export function measureShape(shape: VoxelShape): Measurements {
  const cached = byShape.get(shape);
  if (cached) return cached;
  const signature = shapeSignature(shape);
  const shared = bySignature.get(signature);
  if (shared) {
    byShape.set(shape, shared);
    return shared;
  }
  const result = measureUncached(shape);
  byShape.set(shape, result);
  if (bySignature.size >= MAX_CACHED_MEASUREMENTS) {
    const oldest = bySignature.keys().next().value;
    if (oldest !== undefined) bySignature.delete(oldest);
  }
  bySignature.set(signature, result);
  return result;
}

function shapeSignature(shape: VoxelShape): string {
  let key = shape.locational ? "L|" : "";
  for (const box of shape.boxes) {
    key += `${box.minX},${box.minY},${box.minZ},${box.maxX},${box.maxY},${box.maxZ};`;
  }
  return key;
}

function measureUncached(shape: VoxelShape): Measurements {
  if (shape.boxes.length === 0) {
    return {
      locational: Boolean(shape.locational),
      outerSide: null,
      outerTop: null,
      outerBottom: null,
      side: null,
      top: null,
      bottom: null,
      bounds: null,
      fullCube: false,
      faces: { down: false, up: false, north: false, south: false, west: false, east: false },
    };
  }

  const outerSide = new Set<number>();
  const outerTop = new Set<number>();
  const outerBottom = new Set<number>();

  for (const axis of AXES) {
    const [first, second] = perpendicular(axis);
    for (const a of sampleCoordinates(shape.boxes, first)) {
      for (const b of sampleCoordinates(shape.boxes, second)) {
        const intervals = lineIntervals(shape.boxes, axis, first, a, second, b);
        if (intervals.length === 0) continue;
        const min = intervals[0]!.min;
        const max = intervals[intervals.length - 1]!.max;
        if (axis === "y") {
          outerTop.add(clean(max));
          outerBottom.add(clean(16 - min));
        } else {
          outerSide.add(clean(16 - min));
          outerSide.add(clean(max));
        }
      }
    }
  }

  const side = new Set<number>();
  const top = new Set<number>();
  const bottom = new Set<number>();
  for (const box of shape.boxes) {
    side.add(clean(box.minX));
    side.add(clean(box.maxX));
    side.add(clean(box.minZ));
    side.add(clean(box.maxZ));
    top.add(clean(box.maxY));
    bottom.add(clean(box.minY));
  }

  return {
    locational: Boolean(shape.locational),
    outerSide: sorted(outerSide),
    outerTop: sorted(outerTop),
    outerBottom: sorted(outerBottom),
    side: sorted(side),
    top: sorted(top),
    bottom: sorted(bottom),
    bounds: shapeBounds(shape.boxes),
    fullCube: isFullShape(shape),
    faces: {
      down: touchesFace(shape, "down"),
      up: touchesFace(shape, "up"),
      north: touchesFace(shape, "north"),
      south: touchesFace(shape, "south"),
      west: touchesFace(shape, "west"),
      east: touchesFace(shape, "east"),
    },
  };
}

function perpendicular(axis: Axis): [Axis, Axis] {
  if (axis === "x") return ["y", "z"];
  if (axis === "y") return ["x", "z"];
  return ["x", "y"];
}

function coordinate(box: Box, axis: Axis, max: boolean): number {
  if (axis === "x") return max ? box.maxX : box.minX;
  if (axis === "y") return max ? box.maxY : box.minY;
  return max ? box.maxZ : box.minZ;
}

function sampleCoordinates(boxes: Box[], axis: Axis): number[] {
  const values = new Set<number>([0, 16]);
  for (const box of boxes) {
    values.add(coordinate(box, axis, false));
    values.add(coordinate(box, axis, true));
  }
  const sortedValues = [...values].toSorted((a, b) => a - b);
  const samples: number[] = [];
  for (let i = 0; i < sortedValues.length; i++) {
    const value = sortedValues[i]!;
    samples.push(value);
    if (i + 1 < sortedValues.length) {
      const next = sortedValues[i + 1]!;
      if (next - value > EPS) samples.push((value + next) / 2);
    }
  }
  return samples;
}

function lineIntervals(
  boxes: Box[],
  axis: Axis,
  firstAxis: Axis,
  first: number,
  secondAxis: Axis,
  second: number,
): Interval[] {
  const intervals: Interval[] = [];
  for (const box of boxes) {
    const aMin = coordinate(box, firstAxis, false);
    const aMax = coordinate(box, firstAxis, true);
    const bMin = coordinate(box, secondAxis, false);
    const bMax = coordinate(box, secondAxis, true);
    if (first < aMin - EPS || first > aMax + EPS || second < bMin - EPS || second > bMax + EPS) continue;
    intervals.push({ min: coordinate(box, axis, false), max: coordinate(box, axis, true) });
  }

  intervals.sort((a, b) => a.min - b.min);
  const merged: Interval[] = [];
  for (const interval of intervals) {
    const last = merged[merged.length - 1];
    if (last && interval.min <= last.max + EPS) {
      last.max = Math.max(last.max, interval.max);
    } else {
      merged.push({ ...interval });
    }
  }
  return merged;
}

function shapeBounds(boxes: Box[]): ShapeBounds {
  let minX = Infinity;
  let minY = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let maxZ = -Infinity;
  for (const box of boxes) {
    minX = Math.min(minX, box.minX);
    minY = Math.min(minY, box.minY);
    minZ = Math.min(minZ, box.minZ);
    maxX = Math.max(maxX, box.maxX);
    maxY = Math.max(maxY, box.maxY);
    maxZ = Math.max(maxZ, box.maxZ);
  }
  return { x: (maxX - minX) / 16, y: (maxY - minY) / 16, z: (maxZ - minZ) / 16 };
}

function clean(value: number): number {
  return Math.round(value * 1e6) / 1e6;
}

function sorted(values: Set<number>): number[] {
  return [...values].map(clean).toSorted((a, b) => a - b);
}

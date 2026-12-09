/** Minecraft's horizontal direction serialized names, in rotation order. */
export const HORIZONTAL_DIRECTIONS = ["north", "east", "south", "west"] as const;

export type HorizontalDirection = (typeof HORIZONTAL_DIRECTIONS)[number];

const HORIZONTAL_SET: ReadonlySet<string> = new Set(HORIZONTAL_DIRECTIONS);

export function isHorizontalDirection(value: string): value is HorizontalDirection {
  return HORIZONTAL_SET.has(value);
}

/** Collision maps collapse horizontal orientations into one group. */
function canonicalFacing(value: string): string {
  return isHorizontalDirection(value) ? "sideways" : value;
}

/** Collision maps collapse the two horizontal axes into one group. */
function canonicalAxis(value: string): string {
  if (value === "x" || value === "z") return "horizontal";
  if (value === "y") return "vertical";
  return value;
}

/** The condition-key spelling shared by every state-dependent block field. */
export function canonicalStateValue(name: string, value: string): string {
  if (name === "axis") return canonicalAxis(value);
  if (name === "facing") return canonicalFacing(value);
  return value;
}

/** Dictionary order for condition values; values not listed keep their source order. */
export const STATE_VALUE_ORDER: Readonly<Record<string, readonly string[]>> = {
  facing: ["up", "down"],
  waterlogged: ["true", "false"],
};

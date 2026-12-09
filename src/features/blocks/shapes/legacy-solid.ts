import type { EvaluatedBlockProperties } from "#types/block";

import type { Measurements } from "./measure.ts";

/** Average AABB size of a full-width, three-pixel-high shape: (1 + 3/16 + 1) / 3. */
const LEGACY_SOLID_SIZE = 35 / 48;

export function computeLegacySolid(
  props: Pick<EvaluatedBlockProperties, "forceSolidOn" | "forceSolidOff" | "dynamicShape">,
  measure: Measurements,
): boolean {
  if (props.forceSolidOn) return true;
  if (props.forceSolidOff || props.dynamicShape || !measure.bounds) return false;
  const size = (measure.bounds.x + measure.bounds.y + measure.bounds.z) / 3;
  return size >= LEGACY_SOLID_SIZE || measure.bounds.y >= 1;
}

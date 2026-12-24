import type { PropertyTable } from "#core/pipeline/property";
import type { PotionData } from "#types/potion";

/** Ordered metadata for every potion output field. */
export const POTION_PROPERTIES = {
  id: { name: "ID", kind: "string", ids: true },
  name: { name: "Name", kind: "string" },
  splashName: { name: "Splash name", kind: "string" },
  lingeringName: { name: "Lingering name", kind: "string" },
  tippedArrowName: { name: "Tipped arrow name", kind: "string" },
  color: { name: "Color", kind: "string" },
  effects: { name: "Effects", kind: "object", ids: true },
} satisfies PropertyTable<PotionData>;

export const POTION_FIELD_ORDER: (keyof PotionData)[] = Object.keys(POTION_PROPERTIES) as (keyof PotionData)[];

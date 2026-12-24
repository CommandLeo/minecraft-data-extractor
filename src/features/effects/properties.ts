import type { PropertyTable } from "#core/pipeline/property";
import type { EffectData } from "#types/effect";

/** Ordered metadata for every potion effect output field. */
export const EFFECT_PROPERTIES = {
  id: { name: "ID", kind: "string", ids: true },
  name: { name: "Name", kind: "string" },
  color: { name: "Color", kind: "string" },
  category: { name: "Category", kind: "string", literals: ["beneficial", "harmful", "neutral"] },
  instantaneous: { name: "Instantaneous", kind: "boolean" },
  blendIn: { nullable: true, name: "Blend in", kind: "number", unit: "ticks" },
  blendOut: { nullable: true, name: "Blend out", kind: "number", unit: "ticks" },
  blendOutAdvance: { nullable: true, name: "Blend out advance", kind: "number", unit: "ticks" },
  attributeModifiers: { name: "Attribute modifiers", kind: "object", ids: true },
  soundOnAdded: { nullable: true, name: "Sound on added", kind: "string" },
} satisfies PropertyTable<EffectData>;

export const EFFECT_FIELD_ORDER: (keyof EffectData)[] = Object.keys(EFFECT_PROPERTIES) as (keyof EffectData)[];

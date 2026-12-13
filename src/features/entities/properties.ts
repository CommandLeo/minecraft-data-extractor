import type { PropertyTable } from "#core/pipeline/property";
import type { EntityData } from "#types/entity";

/** Ordered metadata for every entity output field. */
export const ENTITY_PROPERTIES = {
  id: { name: "ID", kind: "string", ids: true },
  name: { name: "Name", kind: "string" },
  mobCategory: {
    name: "Mob category",
    kind: "string",
  },
  width: {
    name: "Width",
    kind: "number",
    unit: "blocks",
    conditional: true,
  },
  height: {
    name: "Height",
    kind: "number",
    unit: "blocks",
    conditional: true,
  },
  eyeHeight: {
    name: "Eye height",
    kind: "number",
    unit: "blocks",
    conditional: true,
  },
  maxHealth: {
    nullable: true,
    name: "Max health",
    kind: "number",
    conditional: true,
    range: true,
  },
  baseArmor: {
    nullable: true,
    name: "Base armor",
    kind: "number",
    conditional: true,
  },
  baseAttackDamage: {
    nullable: true,
    name: "Base attack damage",
    kind: "number",
    conditional: true,
  },
  baseAttackKnockback: {
    nullable: true,
    name: "Base attack knockback",
    kind: "number",
  },
  stepHeight: {
    nullable: true,
    name: "Step height",
    kind: "number",
    unit: "blocks",
  },
  baseMovementSpeed: {
    nullable: true,
    name: "Base movement speed",
    kind: "number",
  },
  baseFollowRange: {
    nullable: true,
    name: "Base follow range",
    kind: "number",
    unit: "blocks",
  },
  baseKnockbackResistance: {
    nullable: true,
    name: "Base knockback resistance",
    kind: "number",
  },
  baseJumpStrength: {
    nullable: true,
    name: "Base jump strength",
    kind: "number",
  },
  baseFlyingSpeed: {
    nullable: true,
    name: "Base flying speed",
    kind: "number",
  },
  baseSafeFallDistance: {
    nullable: true,
    name: "Base safe fall distance",
    kind: "number",
    unit: "blocks",
  },
  undead: {
    name: "Undead",
    kind: "boolean",
  },
  bucketable: {
    name: "Bucketable",
    kind: "boolean",
  },
  shearable: {
    name: "Shearable",
    kind: "boolean",
    conditional: true,
  },
  leashable: {
    name: "Leashable",
    kind: "boolean",
    conditional: true,
  },
  fireImmune: {
    name: "Fire immune",
    kind: "boolean",
  },
  living: {
    name: "Living",
    kind: "boolean",
  },
  hasContainer: {
    name: "Has container",
    kind: "boolean",
  },
  summonable: {
    name: "Summonable",
    kind: "boolean",
  },
  savedOnReload: {
    name: "Saved on reload",
    kind: "boolean",
  },
  breathesUnderwater: {
    name: "Breathes underwater",
    kind: "boolean",
    conditional: true,
  },
  hurtByWater: {
    name: "Hurt by water",
    kind: "boolean",
  },
  opensDoors: {
    name: "Opens doors",
    kind: "boolean",
  },
  picksUpItems: {
    name: "Picks up items",
    kind: "boolean",
  },
  ridesInBoats: {
    name: "Rides in boats",
    kind: "boolean",
    conditional: true,
  },
  rideable: {
    name: "Rideable",
    kind: "boolean",
    conditional: true,
  },
  saddleable: {
    name: "Saddleable",
    kind: "boolean",
    conditional: true,
  },
  hazardImmunities: {
    nullable: true,
    name: "Hazard immunities",
    kind: "string[]",
    ids: true,
  },
  xpDrop: {
    nullable: true,
    name: "XP drop",
    kind: "number",
    conditional: true,
    range: true,
  },
} satisfies PropertyTable<EntityData>;

export const ENTITY_FIELD_ORDER: (keyof EntityData)[] = Object.keys(ENTITY_PROPERTIES) as (keyof EntityData)[];

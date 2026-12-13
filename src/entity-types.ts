import type { ConditionalValue, RangeValue } from "#types/value";

export type { ConditionalValue, RangeValue } from "#types/value";

/** Health is a special range value so horse-family rolls stay explicit. */
export type HealthValue = RangeValue;

export type XpDropValue = RangeValue;

export interface EntityData {
  id: string;
  name: string;
  mobCategory?: string;
  width?: ConditionalValue<number>;
  height?: ConditionalValue<number>;
  eyeHeight?: ConditionalValue<number>;
  maxHealth?: HealthValue | null;
  baseArmor?: ConditionalValue<number> | null;
  baseAttackDamage?: ConditionalValue<number> | null;
  baseAttackKnockback?: number | null;
  stepHeight?: number | null;
  undead?: boolean;
  bucketable?: boolean;
  shearable?: ConditionalValue<boolean>;
  leashable?: ConditionalValue<boolean>;
  fireImmune?: boolean;
  living?: boolean;
  hasContainer?: boolean;
  summonable?: boolean;
  savedOnReload?: boolean;
  breathesUnderwater?: ConditionalValue<boolean>;
  hurtByWater?: boolean;
  opensDoors?: boolean;
  picksUpItems?: boolean;
  ridesInBoats?: ConditionalValue<boolean>;
  rideable?: ConditionalValue<boolean>;
  saddleable?: ConditionalValue<boolean>;
  hazardImmunities?: string[];
  xpDrop?: XpDropValue | null;
}

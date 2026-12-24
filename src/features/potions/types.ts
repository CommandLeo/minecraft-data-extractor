import type { PotionEffectData } from "#types/potion";

export interface ParsedPotion {
  id: string;
  suffix: string;
  color: string;
  effects: PotionEffectData[];
}

export interface PotionRegistryData {
  potions: ParsedPotion[];
}

export interface PotionRowState {
  potion: ParsedPotion;
}

export interface PotionEffectData {
  effect: string;
  duration: number;
  amplifier: number;
}

export interface PotionData {
  id: string;
  name: string;
  splashName?: string;
  lingeringName?: string;
  tippedArrowName?: string;
  color?: string;
  effects?: PotionEffectData[];
}

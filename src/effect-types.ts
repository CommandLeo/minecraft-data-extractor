export interface AttributeModifierData {
  attribute: string;
  modifier: string;
  amount: number;
  operation: string;
}

export interface EffectData {
  id: string;
  name: string;
  color?: string;
  category?: string;
  instantaneous?: boolean;
  blendIn?: number | null;
  blendOut?: number | null;
  blendOutAdvance?: number | null;
  attributeModifiers?: AttributeModifierData[];
  soundOnAdded?: string | null;
}

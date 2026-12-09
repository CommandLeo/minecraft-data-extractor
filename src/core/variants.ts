interface ColorVariant {
  id: string;
  color: string;
}

export interface WeatheringVariantData {
  prefix: string;
  state: string;
}

interface WeatheringVariant {
  id: string;
  prefix: string;
  state: string;
}

export function colorVariants(baseId: string, dyeColors: string[]): ColorVariant[] {
  const stripped = baseId.startsWith("dyed_") ? baseId.slice("dyed_".length) : baseId;
  return dyeColors.map(color => ({ id: `${color}_${stripped}`, color }));
}

export function weatheringVariants(
  baseId: string,
  variants: readonly WeatheringVariantData[],
  specialNames?: ReadonlyMap<string, ReadonlyMap<string, string>>,
): WeatheringVariant[] {
  const names = specialNames?.get(baseId);
  return variants.map(({ prefix, state }) => ({
    id: `${prefix}${names?.get(state) ?? baseId}`,
    prefix,
    state,
  }));
}

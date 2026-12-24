export type PotionItemKind = "potion" | "splash_potion" | "lingering_potion" | "tipped_arrow";

export function resolvePotionName(kind: PotionItemKind, suffix: string, lang: Record<string, string>): string {
  const name = lang[`item.minecraft.${kind}.effect.${suffix}`];
  if (!name) throw new Error(`Potion ${suffix} has no ${kind} display name`);
  return name;
}

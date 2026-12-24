/** Formats a 24-bit RGB integer as `#rrggbb`. */
export function formatColor(value: number): string {
  return `#${(value & 0xffffff).toString(16).padStart(6, "0")}`;
}

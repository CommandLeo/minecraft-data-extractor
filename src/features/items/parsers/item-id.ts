export function resolveItemDisplayName(id: string, lang: Record<string, string>): string {
  // Since 24w33a, some renamed item translations live under .new keys.
  const name = lang[`item.minecraft.${id}.new`] ?? lang[`item.minecraft.${id}`] ?? lang[`block.minecraft.${id}`];
  if (!name) throw new Error(`Item ${id} has no display name`);
  const song = id.startsWith("music_disc_")
    ? lang[`jukebox_song.minecraft.${id.slice("music_disc_".length)}`]
    : undefined;
  const title = song?.includes(" - ") ? song.slice(song.indexOf(" - ") + 3) : song;
  return title ? `${name} ${title}` : name;
}

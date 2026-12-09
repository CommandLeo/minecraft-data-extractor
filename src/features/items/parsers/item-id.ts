export function resolveItemDisplayName(id: string, lang: Record<string, string>): string {
  const name = lang[`item.minecraft.${id}`] ?? lang[`block.minecraft.${id}`];
  if (!name) throw new Error(`Item ${id} has no display name`);
  const song = id.startsWith("music_disc_")
    ? lang[`jukebox_song.minecraft.${id.slice("music_disc_".length)}`]
    : undefined;
  const title = song?.includes(" - ") ? song.slice(song.indexOf(" - ") + 3) : song;
  return title ? `${name} ${title}` : name;
}

import { getFieldDeclarators, getMethodArguments, parseJavaSource, stringValue } from "#core/java";

export function parseJukeboxSongs(source: string | undefined, lang: Record<string, string>): Map<string, string> {
  const songs = new Map<string, string>();
  if (!source) return songs;

  for (const { name, value } of getFieldDeclarators(parseJavaSource(source), true)) {
    if (value.type !== "method_invocation") continue;
    const songId = stringValue(getMethodArguments(value)[0]);
    if (!songId) continue;
    const translated = lang[`jukebox_song.minecraft.${songId}`] ?? lang[`jukebox_song.${songId}`];
    if (!translated) throw new Error(`Jukebox song ${songId} has no display name`);
    songs.set(name, translated);
    songs.set(name.toLowerCase(), translated);
    songs.set(songId, translated);
  }
  return songs;
}

import { fieldName, findFieldAccess } from "#core/java";
import type { FeatureModule } from "#core/pipeline/module";
import { parseJukeboxSongs } from "#features/items/parsers/jukebox";
import type { ItemModuleImpl } from "#features/items/types";
import type { ItemData } from "#types/item";

export const jukeboxModule: FeatureModule<ItemData> = {
  id: "item.jukebox",
  group: "item",
  properties: ["jukeboxSong"],
  classes: [{ key: "jukeboxSongs", names: ["net/minecraft/world/item/JukeboxSongs"] }],
  create(ctx) {
    const songs = parseJukeboxSongs(ctx.source("jukeboxSongs"), ctx.lang);
    const impl: ItemModuleImpl = {
      setters: {
        jukeboxPlayable(props, { args }) {
          const access = findFieldAccess(args[0], "JukeboxSongs");
          const key = access?.field ?? (args[0] ? fieldName(args[0]) : undefined);
          if (!key) throw new Error("Jukebox song reference has no key");
          const song = songs.get(key);
          if (!song) throw new Error(`Unknown jukebox song ${key}`);
          props.jukeboxSong = song;
        },
      },
      apply(row, _ctx, { props }) {
        if (props.jukeboxSong) row.jukeboxSong = props.jukeboxSong;
      },
    };
    return impl;
  },
};

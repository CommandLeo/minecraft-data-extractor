# Usage

## Commands

`src/cli.ts` exposes four commands; the published binary is `minecraft-data-extractor`:

```bash
npx minecraft-data-extractor all       # blocks, items, entities and map colors in one file
npx minecraft-data-extractor blocks
npx minecraft-data-extractor items
npx minecraft-data-extractor entities
```

After a global install the same commands are available without `npx`.

Development scripts wrap the same commands and write into `out/`:

| Script                     | Output                        |
| -------------------------- | ----------------------------- |
| `bun run extract:all`      | `out/{version}.json`          |
| `bun run extract:blocks`   | `out/blocks-{version}.json`   |
| `bun run extract:items`    | `out/items-{version}.json`    |
| `bun run extract:entities` | `out/entities-{version}.json` |

`all` resolves and decompiles the union of the three domains once, then runs each extractor against the same context. Its output is `{ blocks, items, entities, mapColors }`. The single-domain commands write an array.

## Options

| Option                              | Meaning                                                                                                                                                                         |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `-V, --version`                     | Print the tool version and exit.                                                                                                                                                |
| `-v, --minecraft-version <version>` | Minecraft version to download. `latest`/`release` resolve the latest release, `snapshot` the latest snapshot. Default: latest release.                                          |
| `-c, --cache-dir <path>`            | Cache directory for the JAR, decompiled sources and language files. Default: the OS user cache directory.                                                                       |
| `--no-cache`                        | Keep everything in memory. Slower for focused class-ref checks, but leaves no files.                                                                                            |
| `-o, --output <path>`               | Write JSON here. Relative paths resolve under `out/` unless they already start with `out/`. `{version}` is replaced with the resolved version. Without `-o` nothing is written. |
| `--lang <locale>`                   | Language for block, item and entity names. Default `en_us`.                                                                                                                     |
| `--namespaced-ids`                  | Keep the default `minecraft:` namespace on ids and tags in the output.                                                                                                          |
| `--only <ids>`                      | Run only the listed features and their dependencies. Comma separated; prefix wildcards such as `block.*` work.                                                                  |
| `--enable <ids>`                    | Enable extra features on top of the default set.                                                                                                                                |
| `--disable <ids>`                   | Disable features and everything that depends on them.                                                                                                                           |
| `--list-features`                   | Print the feature inventory and exit without downloading or decompiling.                                                                                                        |
| `--silent`                          | No log output.                                                                                                                                                                  |
| `--json`                            | Log as JSON lines. Does not change the JSON data output.                                                                                                                        |
| `--debug`                           | Include debug-level log lines.                                                                                                                                                  |

Examples:

```bash
bun run src/cli.ts blocks --minecraft-version snapshot --cache-dir .cache -o /tmp/blocks.json
bun run src/cli.ts blocks --minecraft-version snapshot --only block.collision-shapes
bun run src/cli.ts items --minecraft-version 26.4 --lang it_it -o 'out/{version}/items.json'
bun run src/cli.ts blocks --list-features
```

## Feature selection

All features are enabled by default. Every output field belongs to a feature module; disabling a module removes its fields from the rows.

- `--only` selects the listed features and pulls in their `requires` dependencies.
- `--disable` removes the listed features and every feature that transitively requires one. An explicitly disabled dependency wins over `--only`: the dependent is skipped instead of re-enabling the dependency.
- `implicit` features are always selected: `block.registry`, `item.registry`, `entity.registry`, `effect.registry`, `potion.registry`, and `shared.map-colors`. Registries enumerate the rows; map colors are part of every block output.
- On `all`, `--only` is scoped per domain. A domain with no matching feature stays empty. Shared features disable their dependents in every domain.

The complete inventory is in [features.md](features.md).

## Output paths

- The CLI writes nothing unless `-o` is passed.
- Relative paths without an `out/` prefix resolve under `out/`, not the current directory. Use `/tmp/...` or an explicit `out/...` path to be sure where the file lands.
- `{version}` is replaced with the version the JAR resolved to (aliases such as `latest` included).
- `out/`, `.cache/` and `dist/` are generated and gitignored.

## Library

```ts
import {
  extractAll,
  extractBlocks,
  extractEntities,
  extractItems,
  extractMapColors,
  extractNames,
  extractEffects,
  extractPotions,
} from "minecraft-data-extractor";
```

The extraction functions take `ExtractOptions` and write nothing unless `outputPath` is set. `extractNames` has its own options described below.

```ts
interface ExtractOptions {
  version?: string; // same aliases as the CLI
  cacheDir?: string; // omit to stay in memory
  outputPath?: string; // same path rules as -o
  lang?: string; // default en_us
  log?: "off" | "text" | "json"; // library default: off
  logLevel?: "debug" | "info" | "warn" | "error";
  silent?: boolean;
  json?: boolean;
  namespacedIds?: boolean; // keep the minecraft: namespace on ids and tags
  only?: string;
  enable?: string;
  disable?: string;
  listFeatures?: boolean;
}
```

Results:

```ts
const all = await extractAll();
// { version, data: { blocks, items, entities, mapColors } }

const blocks = await extractBlocks();
// { version, data: { blocks, mapColors }, features, skipped }

const items = await extractItems();
// { version, data: ItemData[], features, skipped }

const entities = await extractEntities();
// { version, data: EntityData[], features, skipped }

const palette = await extractMapColors();
// Record<string, string> // map color name -> #rrggbb or "transparent"

const effects = await extractEffects();
// { version, data: EffectData[], features, skipped } // standalone; not part of extractAll

const potions = await extractPotions();
// { version, data: PotionData[], features, skipped } // standalone; not part of extractAll

const names = await extractNames({ langs: ["en_us", "it_it"] });
// { version, languages: { en_us: { blocks, items, entities }, it_it: { ... } } }
// Each map is keyed by id, e.g. blocks.stone = "Stone", derived from
// block.minecraft.*, item.minecraft.* and entity.minecraft.* translation keys.
```

`extractNames` takes `{ version?, langs, cacheDir?, ids?, log?, logLevel?, silent?, json? }`. It reads language files from the asset index and does not download the client JAR or decompile anything. Each domain only includes keys whose suffix is a valid ID (`[a-z0-9_]+`); subkeys such as `block.minecraft.banner.base.black` are ignored. Music disc item names include their song title from `jukebox_song.minecraft.*`; wall banners have no translation key of their own and are not synthesized. Block-item names (such as `stone`) exist only under `blocks`, not `items`. When `ids` is set, each listed domain is filtered to those IDs and an omitted domain is empty.

`features` lists the enabled module ids and `skipped` maps skipped module ids to the reason.

Logging is off by default for library calls. Set `log: "text"` (or `silent: false`) for a live progress bar on a terminal and a one-line recap otherwise, or `log: "json"` for line-delimited events.

## Caching

- The CLI defaults to the OS user cache directory (`~/.cache/minecraft-data` on Linux).
- The development scripts pass `--cache-dir .cache`.
- `cacheDir` in the library keeps the same disk cache; omit it to keep everything in memory.
- `--no-cache` is the CLI equivalent of an in-memory run.
- The cache holds the version manifest, `client.jar`, decompiled `.java` sources and language JSON. Writes are best-effort and atomic; a read-only cache directory does not fail the extraction.

Cache layout and download behavior are described in [internals.md](internals.md).

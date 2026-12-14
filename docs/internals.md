# Internals

## Version resolution and download

`src/minecraft-downloader.ts`:

1. `resolveVersionId` maps `latest`/`release` to `manifest.latest.release` and `snapshot` to `manifest.latest.snapshot`; any other value is used as-is.
2. The manifest (`version_manifest_v2.json`) is fetched from `https://piston-meta.mojang.com/mc/game/version_manifest_v2.json` and cached in memory and on disk. If the live fetch fails, a cached manifest is used with a warning.
3. The version's package JSON provides `downloads.client` (URL, size, SHA1) and the asset index.
4. `client.jar` is downloaded as a stream with progress, verified against the SHA1, and cached. A mismatch throws instead of caching a corrupt jar.
5. Language JSON is read from `assets/minecraft/lang/<locale>.json` in the jar, falling back to the asset index and `resources.download.minecraft.net`.

The JAR is opened with `node-stream-zip` for file-backed jars (central directory indexed, entries inflated on demand) and `adm-zip` for in-memory buffers or as a fallback. `src/core/zip.ts` keeps the rest of the code independent of the library.

`version.json` inside the jar provides `world_version`, exposed as `ctx.dataVersion`.

## Cache

`ExtractionCache` (`src/core/cache.ts`) mirrors four artifact kinds:

```
<dir>/version_manifest_v2.json
<dir>/jars/<version>/client.jar
<dir>/decompiled/<version>/<internal/name>.java
<dir>/lang/<version>/<locale>.json
```

- `--no-cache` and a library call without `cacheDir` use an in-memory cache only.
- The CLI defaults to the OS user cache directory; the dev scripts use `.cache`.
- Writes are best-effort and atomic: a unique temp file is written and renamed over the target. A read-only or full cache directory is ignored rather than failing the extraction.
- Cached jars and sources are trusted on later runs. Clear the cache if an older interrupted run may have left a partial file.

## Decompilation

`src/minecraft-decompiler.ts` uses Vineflower (`@run-slicer/vf`) in-process:

- Already cached sources are skipped per version and internal name.
- Top-level classes decompile in batches of 80. Nested classes (`$`) decompile one at a time so Vineflower does not fold them into the parent and drop their key.
- Inner-class resources are passed to each call, so nested references resolve.
- Results are stored in the cache and returned as an internal-name → source record.

## Class files

`src/core/classfile.ts` reads only the constant pool and class header from each `.class` file:

- this/super class, interfaces, method names, fields (name, descriptor, access flags),
- enum constants are identified by the `ACC_ENUM` access flag.

`ClassHierarchy` indexes top-level classes under a package prefix and answers:

- `internalName(simpleName)`,
- `superClass`, `extendsClass`, `hasField`, `methodNames`,
- `overridesMethod` (compared against `BlockBehaviour` for blocks),
- `implementsInterface`, `classesImplementing`.

Reads are cached per JAR; the whole hierarchy is built once per package prefix and reused by all modules.

## Java parsing

`src/core/java.ts` wraps tree-sitter-java and caches aggressively:

- `parseJavaSource(source)` parses each distinct source once (bounded map, newest 2048 sources).
- node field/children/text lookups are cached in `WeakMap`s.
- helpers: method arguments, variable declarators, field access, type names/generic arguments, number literals, integer expression evaluation, method lookup and string values.

Parsing never throws for unknown syntax; a rule that cannot be interpreted returns `null` or `undefined` and the caller falls back. `src/features/blocks/shapes/state.ts` caches parsed trees and defaults per `ClassSources`, and `measure.ts` caches measurements by shape signature (bounded).

## Data files

These are read directly from the JAR, without decompilation:

- **Tags** (`src/core/tags.ts`): every `data/minecraft/tags/**/*.json` under the requested directories, normalized to `minecraft:` ids; nested `#tag` references are expanded with cycle protection; inverted maps give entry → tags.
- **Loot tables** (`src/features/shared/block-loot-tables.ts`): block loot pools, treating silk-touch conditions as gates. Nested loot-table entries and inverted conditions are not resolved.
- **Structure templates** (`src/features/shared/structures.ts`, NBT reader in `src/features/shared/nbt.ts`): gzipped big-endian NBT read by a streaming collector (`node:zlib` inflate, numeric and array payloads skipped by length) that keeps palette blocks and jigsaw `final_state`; processor lists contribute their `output_state` blocks.
- **Worldgen** (`src/features/shared/worldgen.ts`): `noise_settings`, material rules and conditions, block state providers, features and configured features; every `minecraft:` id counts, except tag ids, registry type names, blocks a feature may replace or sit on (`blocks`, `can_be_placed_on`, `valid_blocks`, `accepted_neighbors`) and the generation markers (`air`, `jigsaw`, `structure_block`, `structure_void`). Feature and noise ids share the shape, so nothing here decides what is a block: the block module asks only about real registry rows. A `random_block` provider is the one place a tag is expanded, because its `blocks` field — a tag or a list of ids — is what the feature places. Placed features only name other features, so they are skipped.
- **Recipes** (`src/features/items/parsers/recipes.ts`): crafting/stonecutting results, brewing reagents (recipe JSON, or `PotionBrewing.addVanillaMixes` on 26.2), smelting/smoking/blasting ingredients and times, using the item tag map.
- **Language** (`src/minecraft-decompiler.ts`): `assets/minecraft/lang/<locale>.json` for names.

Creative tabs, jukebox songs, sulfur cube archetypes and item names are parsed from decompiled sources with the same tree-sitter helpers.

## Process-wide state

- Parsed classes, statics, instances and warnings live on the per-extraction `ShapeEvaluator`.
- State trees/defaults are cached per `ClassSources`.
- Class headers and hierarchies are keyed by the JAR object; downloaded jars, decompiled sources and language files are cached per version in `ExtractionCache`.
- Log configuration is process-global (`#core/log`); concurrent library calls share it.
- The Java source parse cache is process-wide but keyed by source text and bounded.

## Project

Minecraft data extractor: download a Mojang `client.jar`, decompile selected classes, parse them with tree-sitter, write JSON. Bun for install/tests; the published package needs Node >= 22.12, and running the TypeScript sources directly needs 22.18; `tsdown` builds `dist/`.

`src/cli.ts` is the CLI entry, `src/index.ts` the public library entry: keep feature logic out of both. The pipeline is `src/core/pipeline/{runner,module}.ts`; each domain has `run.ts` (wiring) and `extract.ts` (row loop). Full docs: `docs/index.md`.

## Commands

- `bun install`
- Full verification: `bun run lint && bun run format:check && bun test && bun run typecheck && bun run build`
- One test file: `bun test test/light.test.ts`; one test: `bun test -t "candle"`
- Focused extraction: `bun run extract:blocks -- --minecraft-version <v> --only block.collision-shapes -o /tmp/out.json`
- Feature ids: `bun run extract:blocks -- --list-features` (also `items`/`entities`)

## Hard rules

- Selection: all features on by default; `implicit` always selected; `--only` pulls dependencies; `--disable` drops dependents; disabled modules omit their fields.
- Generated: `out/`, `.cache/`, `dist/` are gitignored; never commit them.
- Output: item rows stay flat; block/entity state values are nested condition maps, never comma-joined keys; collision outer extents are not clamped; canonical state keys and the shulker `open` pseudo-state are part of the contract (`docs/conditions.md`).
- New property: module in `src/features/<domain>/modules/`, register it, add a `*_PROPERTIES` entry, reference it from `module.properties`, document it in `docs/<domain>.md`. Table order is output order; fields without an enabled owner are dropped.
- Parsing: use `#core/java` helpers and existing parser patterns; resolve constants with `src/features/blocks/parsers/constants.ts` (no blind lowercasing); prefer schema/source-derived values; build condition maps with `buildConditionalMap`/`collapseEquivalentValues`.
- Class refs: internal JVM names, first existing alias, missing required class skips the module and dependents, `UnsupportedFeature` for unknown layouts, keyed refs for arbitrary sources. Use `shared.collision-shapes` for shape/occlusion/support/light classes; living entity classes come from `shared.entity-classes`. `block.registry` is implicit, so `ctx.source("blocks")` and `ctx.source("blockBehaviour")` are normally available to block modules.
- Version: the version string is for download/cache/logs only; behavior uses `ctx.dataVersion`; `minDataVersion`/`maxDataVersion` are inclusive; add aliases for renamed classes; keep both the legacy and number-provider compost/fuel paths (`docs/items.md`).
- Conventions: import aliases `#core/*`, `#features/*`, `#minecraft/*`, `#types/*`; log through `#core/log` (no raw `console.log` in feature code); never pack multiple values into one output object (plain objects are reserved for `name=value` condition maps; use separate flat fields); keep shape fallbacks instead of failing; keep the zip abstraction and the decompiler's inner-class resources (do not read the whole JAR into memory); tests are in-memory (no network/JAR); `bun run build` must keep working; save and diff `out/*.json` after extraction changes, focused `--only` runs first.

## More detail

- `docs/architecture.md` — pipeline, modules, class refs, projection, failure policy
- `docs/usage.md` — CLI/library options, selection, paths, cache, logs
- `docs/features.md` — feature inventory and dependencies
- `docs/contributing.md` — property/feature checklist and output diffing
- `docs/shapes.md`, `docs/internals.md` — shape evaluator and download/decompile/cache internals

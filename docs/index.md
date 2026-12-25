# Documentation

This project turns a Minecraft `client.jar` into JSON rows for blocks, items, entities, effects and potions, plus the map color palette. The data comes from decompiled Java sources, block/item registries and the JAR's data files (tags, loot tables, recipes, language), not from a hand-maintained database.

```text
client.jar
  → dataVersion + language
  → class resolution (ClassRef aliases, version bounds)
  → decompile selected classes (Vineflower WASM)
  → per-domain modules parse the sources with tree-sitter
  → rows are projected to the enabled feature fields
  → JSON
```

## Map

| Page                               | Contents                                                              |
| ---------------------------------- | --------------------------------------------------------------------- |
| [usage.md](usage.md)               | CLI flags, selection rules, output paths, cache, logging, library API |
| [architecture.md](architecture.md) | Pipeline stages, feature modules, class refs, projection              |
| [features.md](features.md)         | Every feature id with its group, dependencies and written fields      |
| [conditions.md](conditions.md)     | How to read condition maps, collision values and pseudo-states        |
| [blocks.md](blocks.md)             | Block row and how each block field is extracted                       |
| [items.md](items.md)               | Item row and how each item field is extracted                         |
| [entities.md](entities.md)         | Entity row and how each entity field is extracted                     |
| [effects.md](effects.md)           | Effect row and how each field is extracted                            |
| [potions.md](potions.md)           | Potion row, color calculation, tipped arrow names and fields          |
| [shapes.md](shapes.md)             | Shape evaluation, collision contexts and measurement                  |
| [internals.md](internals.md)       | Download, decompilation, caches and source parsing                    |
| [contributing.md](contributing.md) | Adding a property or feature, tests, verification                     |

## Version support

The exact version string is only used to download the JAR, name cache paths and label logs. Behavior is gated on `ctx.dataVersion`, the JAR's `world_version` from `version.json`. Snapshots rename and move classes; aliases and inclusive `minDataVersion`/`maxDataVersion` bounds handle that. See [architecture.md](architecture.md#version-handling).

## Output model

- Block and entity rows are flat scalars or **condition maps** keyed by state (`waterlogged=true`, `baby=false`, `context=above`). Item rows are flat.
- A field written by an enabled module is always present. `null` means the row has no value for it; collections use `[]`. A field is absent only when its module is disabled.
- `blocks`, `items`, `entities`, `effects` and `potions` rows follow vanilla registry order (Java declaration order of the registry class), not alphabetical order.
- Field order follows the property tables in `src/features/<domain>/properties.ts`.
- Row ids, id arrays and tag predicates omit the default `minecraft:` namespace, e.g. `oak_planks`. Pass `--namespaced-ids` to keep it.

See [conditions.md](conditions.md) for the exact value format.

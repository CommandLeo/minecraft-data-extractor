# Contributing

## Setup and verification

```bash
bun install
bun run lint && bun run format:check && bun test && bun run typecheck && bun run build
```

Useful focused commands:

```bash
bun test test/light.test.ts       # one file
bun test -t "candle"              # one test name
bun run src/cli.ts extract blocks --minecraft-version snapshot --only block.collision-shapes --output out.json
bun run src/cli.ts extract blocks --list-features
```

## Adding a property

1. **Row type:** add the optional field to `BlockData`, `ItemData` or `EntityData` in `src/block-types.ts` / `src/item-types.ts` / `src/entity-types.ts`.
2. **Property metadata:** add an entry to `BLOCK_PROPERTIES`, `ITEM_PROPERTIES` or `ENTITY_PROPERTIES` in `src/features/<domain>/properties.ts`:

   ```ts
   myField: {
     name: "My field",
     kind: "boolean",          // boolean | string | number | string[] | number[] | object
     unit: "ticks",            // optional
     conditional: true,        // optional: may be a condition map
     range: true,              // optional: may be a numeric set (exact values and [min, max] intervals)
     literals: ["partial"],    // optional: extra string literals beside kind
     nullable: true,           // optional: emit null (or []) when the row has no value
     ids: true,                // optional: contains ids/tags, stripped of the default minecraft: namespace
   },
   ```

   Table order is output order. `satisfies PropertyTable<Row>` keeps it complete.

3. **Module:** add or extend a module in `src/features/<domain>/modules/`. List the field name in the module's `properties` array (the metadata entry stays in `*_PROPERTIES`) and write the field in `apply` (or set it on the props object and copy it in `apply`).
4. **Register the module:** add it to the domain's `extract.ts` module array if it is new. Order matters: `requires` is resolved topologically, and fields with multiple owners follow module order.
5. **Document it:** add a row to `docs/<domain>.md`. `test/docs.test.ts` checks that every `*_PROPERTIES` key appears in the matching page.
6. **Test it:** add a small in-memory test for new parsing/evaluation logic; run the verification commands and a focused extraction.

A field written in code but missing from every enabled module's `properties` is dropped by projection. A field in the row type but missing from the property table fails type checking. A `nullable` property is always present when its module runs: projection writes `null` (or `[]` for array kinds) when the module left it unset, so the row type should include `null`.

## Naming

Output fields are lowerCamelCase, and one concept uses the same word in blocks, items and entities. The human `name` label must describe the same concept as the id.

- Booleans read as a claim about the row: `has*` when it owns a component, `is*` for a state predicate, `-able` for a capability, and a third-person verb for behavior (`blocksSkylight`, `opensDoors`).
- Arrays are plural nouns, never predicates (`repairItems`, `hazardImmunities`). A list that scopes a boolean shares its stem (`spawnable` / `spawnableFor`).
- A number does not repeat its unit; the `unit` metadata carries ticks, seconds, blocks or pixels.
- Drop `is`/`can`/`has` only while the remaining word still reads as a claim, and keep the word that carries the meaning (`ridesInBoats`, not `rideableInBoat`).

## Adding a feature

```ts
export const myModule: FeatureModule<BlockData> = {
  id: "block.my-thing",
  group: "block",
  properties: ["myField"],
  requires: ["block.registry", "shared.collision-shapes"], // only what is needed
  classes: [
    { key: "myClass", names: ["net/minecraft/.../MyClass"] },
    { key: "maybe", names: ["net/minecraft/.../Maybe"], optional: true },
  ],
  create(ctx) {
    const source = ctx.source("myClass");
    // parse once, then return apply/finalize/setters
    return {
      apply(row, _ctx, state) {
        row.myField = true;
      },
    };
  },
};
```

- `id` must be unique; `group` controls the feature listing.
- `requires` also pulls dependencies in when selected with `--only` and drops the module when a dependency is disabled.
- `classes` accepts a function of `{ zip, dataVersion }` for version-dependent refs.
- `implicit: true` is reserved for the domain registries and shared palette.
- Missing required classes or `UnsupportedFeature` skip the module and its dependents; never leave half-written fields.

## Data sources and constants

- Prefer source-derived values over hardcoded lists. Hardcoded families (slime sizes, survival unobtainables) are documented where they live.
- Enum and registry constants go through `src/features/blocks/parsers/constants.ts`, which resolves aliases, enum constructor serialized names and `key("...")` resource keys. Lowercasing is the last resort when the initializer has no string.
- Use the existing parsers before adding tree-sitter traversal: `src/features/blocks/parsers/`, `src/features/items/parsers/`, `src/features/entities/parsers/`, and the helpers in `#core/java`.
- Version behavior uses `ctx.dataVersion`, never the version string. Add class aliases or inclusive `minDataVersion`/`maxDataVersion` bounds for moved/renamed classes.
- Keep both legacy and modern item compost/fuel paths; see [items.md](items.md#compost-and-cooking-fuel).

## Output conventions

- Item rows stay flat: scalars, arrays and booleans. Do not add object/record item values.
- Block and entity state-dependent values use nested condition maps via `buildConditionalMap` (`src/features/blocks/shapes/conditions.ts`). Never join conditions with commas.
- Use `collapseEquivalentValues` with `canonicalStateValue` for `axis`, horizontal `facing` and pipe sides.
- Collision extents are not clamped; `16 - min` can be negative or above 16.
- Shulker boxes use an `open` block-entity pseudo-state and keep `facing`.
- Report progress through `#core/log` (`printWarning`, `printDetail`, `ctx.progress`); no raw `console.log` in feature code.
- Keep shape/light fallbacks (full block or empty shape plus a warning); do not fail the whole extraction for one unevaluable shape.

## Verification and diffs

For extraction changes:

1. Save the existing `out/*.json`.
2. Run a focused `--only` extraction first.
3. Run the full target with `extract` or one of the legacy aliases.
4. Diff the JSON and state intentional changes. Version-specific differences are expected; unexplained changes in unrelated fields are not.

Do not commit `out/`, `.cache/` or `dist/`.

## Code layout

- `src/core/`: CLI plumbing, pipeline, JAR/zip, cache, log, progress, class files, Java parsing.
- `src/extract.ts` and `src/extract-core.ts`: target selection and the shared multi-domain extraction runner.
- `src/features/<domain>/`: `run.ts` (domain descriptor and public wrapper), `extract.ts` (row loop), `properties.ts` (output metadata), `modules/`, `parsers/`, `shapes/` (blocks only).
- `src/features/shared/`: shared data and class-ref modules.
- Internal imports use the package aliases `#core/*`, `#features/*`, `#minecraft/*`, `#types/*`.

`src/cli.ts` is the CLI entry and `src/index.ts` the public library entry; keep feature logic out of both. `bun run build` must keep working after entry-point or public-type changes.

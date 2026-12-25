# Architecture

## Pipeline

`preparePipeline` in `src/core/pipeline/runner.ts` does everything up to, but not including, row extraction:

1. **Select modules:** `selectModules` in `src/core/pipeline/module.ts` resolves `--only`, `--enable` and `--disable`, adds `implicit` modules, closes the dependency graph and orders the result topologically.
2. **Resolve the version:** `latest`/`release`/`snapshot` are resolved through Mojang's manifest.
3. **Download the JAR:** cached under the version id; SHA1 checked against the manifest.
4. **Read the data version:** `version.json` → `world_version`, exposed as `ctx.dataVersion`.
5. **Load the language map:** from the JAR's `assets/minecraft/lang/<locale>.json`, else from the version's asset index.
6. **Resolve classes:** every module's `ClassRef` list is matched against the JAR. Refs outside their data-version range are ignored; the first existing alias wins. A missing required class skips the module and its dependents.
7. **Decompile:** selected classes are decompiled in batches, cached by version and internal name.
8. **Create modules:** each remaining module's `create(ctx)` runs in dependency order. It may return `data` for dependent modules and `apply`/setter callbacks for rows. `UnsupportedFeature` skips the module and its dependents.

`preparePipeline` is followed by domain extraction: the target's required module is validated (the registry for row domains), the domain extractor (`extractBlockRows`, `extractItemRows`, `extractEntityRows`, `extractEffectRows`, `extractPotionRows`) runs, and rows are projected.

`extract` scopes the selection for each requested target, resolves and decompiles the union of modules once, then runs each domain extractor against the same `ModuleContext`. Each domain exports a descriptor from its `run.ts`; `src/extract-core.ts` combines them. `extractAll` is a deprecated wrapper around `extract` with blocks, items, entities, and map colors.

## Feature modules

A module is a `FeatureModule<Row>` (`src/core/pipeline/module.ts`):

```ts
interface FeatureModule<Row> {
  id: string;
  group: "block" | "item" | "entity" | "effect" | "potion" | "shared";
  properties: readonly (keyof Row)[]; // fields this module writes
  implicit?: boolean; // always selected in its domain
  requires?: readonly string[]; // module ids
  classes?: readonly ClassRef[] | (({ zip, dataVersion }) => readonly ClassRef[]);
  create(ctx: ModuleContext): ModuleImpl<Row>;
}

interface ModuleImpl<Row, State> {
  data?: unknown; // available via ctx.data(moduleId)
  apply?(row: Row, ctx: ModuleContext, state: State): void;
}
```

- `properties` drives output projection. A field written by code but absent from an enabled module's `properties` is dropped.
- Modules run in topological order, so a module sees the rows already written by its dependencies.
- Domain extractors own the row loop; they enumerate blocks, items, entities, effects and potions, evaluate the Java property chain into an intermediate props object where needed, then call each module's `apply`.
- Block and item modules may also register `setters` for Java builder methods (`strength`, `lightLevel`, `stacksTo`, …); the evaluator calls them while walking the source chain.
- `shared` modules provide data or shared classes: tag maps, dye colors, weathering prefixes, loot tables, collision-shape class sets, living-entity class sets.

## Projection

`projectRows` keeps:

- `id` and `name` (domain base fields), and
- every field named by an enabled module's `properties`.

Fields are written in property-table order, then any remaining enabled fields. A field marked `nullable` is emitted as `null` (or `[]` for array kinds) when the row has no value; other fields are always written by their module. A field marked `ids` loses the default `minecraft:` namespace unless `namespacedIds` is set. Disabling a feature removes its fields instead of nulling them.

## Class references and sources

`ClassRef` names are internal JVM names with `/` and no `.class` suffix. A ref resolves to the first alias present in the JAR, subject to inclusive `minDataVersion`/`maxDataVersion` bounds.

```ts
{
  key: "blocks",
  names: ["net/minecraft/world/level/block/Blocks"],
  optional: false,
}
```

- Missing **required** classes skip the module and everything requiring it.
- Missing **optional** classes leave the module running; its code must handle `undefined`.
- `ctx.source(key)` returns the decompiled source for that ref key.
- A ref whose `key` is the internal class name makes that source available under that key. Modules needing arbitrary classes declare keyed refs; they cannot see another module's key.
- `block.registry` is implicit and declares `blocks` and `blockBehaviour`, so most block modules can call `ctx.source("blocks")` and `ctx.source("blockBehaviour")`.
- `shared.collision-shapes` owns the block class set for shape, occlusion, support and light methods. Modules that evaluate shapes (including tick and spawn rules) depend on it instead of redeclaring those classes. `shared.entity-classes` does the same for living entity classes.

Sources are parsed with tree-sitter (`src/core/java.ts`). Helpers such as `getMethodArguments`, `findFieldAccess`, `getVariableDeclarator`, `typeBaseName`, `evaluateIntExpression` and `parseJavaSource` are cached and shared. Parsing never fails the run; unknown constructs produce `null`/`undefined` and the feature-specific fallback decides what to do.

## Version handling

- The version string is for downloading, cache paths and logs only.
- Behavior compares `ctx.dataVersion`, never version strings.
- `ClassRef.minDataVersion` / `maxDataVersion` are inclusive.
- Snapshots rename and move classes. Add aliases or bounds instead of assuming a name is stable.
- Some data has two source eras: item compost/cooking fuel uses `ComposterBlock.bootStrap()` plus `FuelValues` before number providers, and `ContextIntProviders`/`NumberProviders` after. Both paths are kept; see [items.md](items.md#compost-and-cooking-fuel).

## Failure policy

There are three levels:

- **Fallback:** shape evaluation, light evaluation and placement summarization warn and use a conservative value (full block, empty shape or `complex`). The extraction continues.
- **Skip:** a missing required class or an `UnsupportedFeature` skips the module and its dependents with a warning. The CLI reports `skipped` reasons.
- **Fail:** malformed registries, missing ids or missing display names throw. This catches real layout changes instead of silently emitting wrong data.

## Concurrency and process state

One extraction uses one `ModuleContext`, one shape evaluator and one set of parsed sources. Parsed class/state caches are scoped to those objects, so extracting a second version in the same process does not reuse the first version's ASTs. Logging configuration is process-global; concurrent library calls share it.

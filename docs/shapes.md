# Shapes

Block collision, support, occlusion and light behavior comes from decompiled `VoxelShape` expressions. `src/features/blocks/shapes/` evaluates a subset of Java, measures the result, and feeds the block modules.

## Representation

- A `VoxelShape` is a list of `Box`es in the block's 0-16 coordinate space, plus a `locational` flag for shapes translated by world position.
- `shape.ts` builds and combines shapes: `box`, `block`, `empty`, `column`, `cube`, `boxZ`, unions, subtractions, rotations, matrices and face tests.
- Measurements are in `measure.ts`:
  - every collision surface coordinate per axis (`side`, `top`, `bottom`),
  - outer extents (`outerSide`, `outerTop`, `outerBottom`),
  - bounds in blocks, `fullCube`, and whether the shape touches each face. See [conditions.md](conditions.md#collision-extents) for the value format.

## State schema

`state.ts` parses a block class's `createBlockStateDefinition` chain, including superclasses, into a `StateSchema`:

- properties with values (booleans, integers, enums; enum values come from the enum class-file constants),
- defaults from `registerDefaultState(...)` assignments,
- orientation-only properties that are ignored during enumeration unless a shape actually reads them.

`getCachedSchema`/`parseStateSchema` cache by `ClassSources` and internal class name, so a second version never reuses another version's ASTs. `enumerateStates` walks the schema; modules narrow it with `enumerateStatesFor(schema, readProperties)` when they only care about some properties.

## Evaluator

`ShapeEvaluator` interprets the shape methods (`getShape`, `getCollisionShape`, `getOcclusionShape`, `getBlockSupportShape`, `getLightDampening`, `isRandomlyTicking`, spawn predicates) with a small Java interpreter:

- literals, numbers, booleans, strings, enums, arrays, maps and streams,
- field access on `this`, static fields, constants and inheritance,
- constructors, `super(...)`, field initializers and static initializers,
- local variables, assignments, `if`/`return`, ternaries and switch expressions/statements,
- method calls, `super.method(...)`, lambdas, method references, `Map`/`List`/`Set` helpers, `IntStream`, `Math`, `Direction`, `BooleanOp` combination helpers.

Class sources come from `ClassSources` (`ctx.source(internalName)` plus import/package resolution); class headers come from the JAR's `.class` files, so hierarchy and override checks do not need the source. Static values and parsed classes are cached per evaluator, one evaluator per extraction.

## Collision contexts

Some blocks return a different shape depending on the `CollisionContext`. The evaluator records which contexts a shape reads and the collision module re-evaluates with the full set:

- `above` (default): sampled from above; always evaluated.
- `level`: sampled on the same level (scaffolding, for example).
- `below`, `placement`: positional contexts.
- entity contexts/profiles: a shape that depends on the entity (for example passengers).

Contexts appear in output as `context=<kind>` condition keys only when the block uses them.

## Block-entity pseudo-states

Shulker boxes have no `open` block state. The modules add an `open=false/true` pseudo-state and use:

- `shulkerOpenShape(facing)` for collision,
- `shulkerOpenSupportShape(facing)` for support faces,
- full-block values for the closed state.

`facing` is kept for shulker boxes because the open lid direction changes the shape.

## Failure and fallback

`UnsupportedShape` is the only expected failure. Modules catch it and use a conservative value:

| Module                        | Fallback                                      |
| ----------------------------- | --------------------------------------------- |
| `block.collision-shapes`      | full block shape, warning                     |
| `block.support-shapes`        | full block if `canOcclude`, otherwise empty   |
| `block.solid-render`          | `!isNonFullShape(className)`                  |
| `block.grass`                 | full or empty shape depending on `canOcclude` |
| `block.random-ticks`          | static `.randomTicks()` flag                  |
| `block.is-valid-spawn`        | full block / empty support shape, warning     |
| `block.grass` per-state light | render/occlusion fallback                     |

Other exceptions propagate and fail the extraction. `warnOnce` keys are per run.

## Measurement details

- Shapes are sampled at every box boundary coordinate plus midpoints between boundaries, so thin gaps are not missed.
- Intervals are merged with an epsilon (`1e-7`) before extents are taken.
- `outerTop` is `maxY`; `outerBottom` is `16 - minY`; `outerSide` is `max` and `16 - min` along x/z. Values are rounded to 6 decimals and never clamped.
- `fullCube` means exactly the full 16³ box.
- `locational` shapes report extents as `"locational"` and are never full cubes.

## Limits

The evaluator covers the constructs vanilla block code uses, not all of Java. Known shortcuts are documented in code comments:

- only `Collectors.toMap` with `Entry::getValue`,
- only direct constructions for some parsers (a subclass or helper factory needs hierarchy evaluation),
- a missing or unsupported shape method uses the class default and warns,
- shape methods inherited from classes outside the decompiled set cannot be evaluated.

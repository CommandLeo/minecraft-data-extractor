# Blocks

A block row is produced for every field in `Blocks.java` whose type is `Block`, `ColorCollection` or `WeatheringCopperCollection`. The id comes from the `BlockItemIds`/`BlockIds` constant passed to `register(...)`; color and weathering collections expand into one row per variant.

The row is built in three steps:

1. **Property chain:** `BlockBehaviour.Properties` defaults are read from `BlockBehaviour.java`, then every builder call in the field initializer is applied, then inherited properties from `ofLegacyCopy`/`ofFullCopy` and dynamic helper methods in `Blocks.java`.
2. **Module finalization:** modules can adjust variant-specific values (`finalizeProps`).
3. **Row application:** each enabled module writes its fields, using the parsed props and, where needed, the block class, state schema and shape evaluator.

A field can be declared by more than one module. The later module wins because modules run in dependency order:

| Field                              | Owners in order                                                                             |
| ---------------------------------- | ------------------------------------------------------------------------------------------- |
| `hasCollision`                     | `block.collision` (builder flag), `block.collision-shapes` (effective value, condition map) |
| `replaceable`                      | `block.material` (builder flag), `block.replaceable` (effective value, condition map)       |
| all collision/support/shape fields | `block.collision-shapes` / `block.support-shapes`                                           |

## Field reference

Field order in the JSON follows `BLOCK_PROPERTIES` in `src/features/blocks/properties.ts`. Condition map syntax and collision value meanings are in [conditions.md](conditions.md).

### Registry: `block.registry`

| Field  | Type   | Extracted from / rule                                                                                                                            |
| ------ | ------ | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `id`   | string | The block id resolved from the field's `BlockItemIds` or `BlockIds` argument, without the default `minecraft:` namespace.                        |
| `name` | string | `block.minecraft.<id>` in the language map. Wall banners fall back to the standing banner key with `Wall` inserted. A missing name fails loudly. |

### Destroy: `block.destroy`

Defaults come from the `destroyTime` and `explosionResistance` fields of `BlockBehaviour.Properties`.

| Field                 | Type             | Rule                                                                                                                                                          |
| --------------------- | ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `destroyTime`         | number (seconds) | `.strength(v)` sets time and resistance to `v`; `.strength(t, r)` sets both; `.destroyTime(v)` sets time only; `.instabreak()` sets both to `0`. Default `0`. |
| `explosionResistance` | number           | Same setters; `.explosionResistance(v)` sets resistance only. Default `0`.                                                                                    |

### Movement: `block.movement`

| Field                   | Type   | Rule                                                        |
| ----------------------- | ------ | ----------------------------------------------------------- |
| `friction`              | number | `.friction(v)`; default from `Properties.friction` (`0.6`). |
| `speedFactor`           | number | `.speedFactor(v)`; default `1`.                             |
| `jumpFactor`            | number | `.jumpFactor(v)`; default `1`.                              |
| `bounceRestitution`     | number | `.bounceRestitution(v)`; default `0`.                       |
| `fallDistanceReduction` | number | `.fallDistanceReduction(v)`; default `0`.                   |

### Pathfinding: `block.pathfinding`

`pathfindableLand`, `pathfindableWater` and `pathfindableAir` are `BlockBehaviour.isPathfindable(state, PathComputationType)` for `LAND`, `WATER` and `AIR`. They answer "can this movement type pass through the block's position", not "can it stand on the block": a slab is not land-pathfindable even though its top is walkable.

The default is `!fullCube` for `LAND` and `AIR`, and `fluidState == water` for `WATER`. Overrides cover closed/open doors, fence gates and trapdoors, snow layers 1-4, waterlogged slabs/shelves/statues, water and lava blocks, powder snow, and the many classes that return `false`.

| Field               | Type          | Rule                                                         |
| ------------------- | ------------- | ------------------------------------------------------------ |
| `pathfindableLand`  | boolean / map | `isPathfindable(LAND)` per state.                            |
| `pathfindableWater` | boolean / map | `isPathfindable(WATER)` per state.                           |
| `pathfindableAir`   | boolean / map | `isPathfindable(AIR)` per state.                             |
| `pathType`          | string / map  | The base `PathType` at the block's own position, lowercased. |

`pathType` is the position-local classifier from `WalkNodeEvaluator.getPathTypeFromState`: `open`, `trapdoor`, `powder_snow`, `damaging`, `sticky_honey`, `cocoa`, `damage_cautious`, `lava`, `fire`, `door_open`, `door_wood_closed`, `door_iron_closed`, `rail`, `leaves`, `fence`, `blocked` or `water`. Context-derived types (`walkable`, `fire_in_neighbor`, `damaging_in_neighbor`, `water_border`, `on_top_of_*`, `big_mobs_close_to_danger`) depend on neighbouring blocks and are not emitted.

On 26.4+ the classifier uses the `pathfinding/*` block tags and reports their enum names (`drop_down`, `sticky`, `avoid_in_air`, ...). On 26.2/26.3 it compiles `WalkNodeEvaluator.getPathTypeFromState` and the methods it calls. The names are vanilla's, so they differ between those versions. A class that overrides `isPathfindable` in a pattern this module does not know is treated as `false`.

### Collision flags: `block.collision`

Defaults are the `hasCollision` and `canOcclude` fields of `BlockBehaviour.Properties`.

| Field          | Type    | Rule                                                                                                                                                                                                                              |
| -------------- | ------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `hasCollision` | boolean | `.noCollision()` sets it (and occlusion) false; otherwise the property default `true`. `.dynamicShape()` affects solidity only. When collision shapes are evaluated, this builder value is replaced by the effective value below. |
| `canOcclude`   | boolean | `.noOcclusion()` or `.noCollision()` clears it; default `true`.                                                                                                                                                                   |

### Collision shapes: `block.collision-shapes`

Evaluates `getCollisionShape` for every reachable state and for each context the block actually reads. States are enumerated from the parsed state schema; positional/entity contexts are added only when the evaluated shape reads them. `null` means an empty shape in that state/context.

| Field                  | Type                    | Rule                                                                                                                                             |
| ---------------------- | ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `hasCollision`         | boolean / map           | `false` when the evaluated collision shape is empty; a condition map when it varies. Keys and contexts match the collision extent fields.        |
| `legacySolid`          | boolean / map           | Vanilla `calculateSolid`: `forceSolidOn` → true, `forceSolidOff`/`dynamicShape`/empty → false, else average AABB size ≥ `35/48` or `height ≥ 1`. |
| `outerCollisionSide`   | number / number[] / map | Per sampled line along x or z: `max` and `16 - min`.                                                                                             |
| `outerCollisionTop`    | number / number[] / map | Topmost `maxY`.                                                                                                                                  |
| `outerCollisionBottom` | number / number[] / map | `16 - minY`.                                                                                                                                     |
| `collisionSide`        | number / number[] / map | Every surface coordinate along x or z, including internal surfaces.                                                                              |
| `collisionTop`         | number / number[] / map | Every y surface coordinate.                                                                                                                      |
| `collisionBottom`      | number / number[] / map | Every below-block y surface coordinate.                                                                                                          |
| `fullCube`             | boolean / map           | Collision shape is exactly the full 16³ cube.                                                                                                    |
| `topFaceCollision`     | boolean / map           | Collision shape touches `y=16`.                                                                                                                  |
| `bottomFaceCollision`  | boolean / map           | Collision shape touches `y=0`.                                                                                                                   |
| `sideFaceCollision`    | boolean / map           | North-facing collision face (only the north side is reported).                                                                                   |

Notes:

- `measure.ts` converts extents with `16 - min` for the outer fields; values are not clamped, so shapes outside the block can be negative or above 16.
- `ScaffoldingBlock`'s impossible `bottom=true, distance=0` states are skipped (`isReachableState`).
- Shulker boxes get an `open` pseudo-state, and open lids use `shulkerOpenShape`. `facing` is kept.
- Shape evaluation failures fall back to a full block plus a warning; a missing shape method warns and uses the class default.

### Support shapes: `block.support-shapes`

Evaluates the support shape (`getBlockSupportShape` when overridden, else the collision shape) and reports face coverage used by vanilla `SupportType`.

| Field              | Type          | Rule                                                                   |
| ------------------ | ------------- | ---------------------------------------------------------------------- |
| `topFaceFull`      | boolean / map | Support shape fully covers the top boundary face (`SupportType.FULL`). |
| `bottomFaceFull`   | boolean / map | Fully covers the bottom boundary face.                                 |
| `sideFaceFull`     | boolean / map | Fully covers the north boundary face.                                  |
| `topFaceCenter`    | boolean / map | Top face covers the 2×2 center (`CENTER`).                             |
| `bottomFaceCenter` | boolean / map | Bottom face covers the 2×2 center.                                     |
| `topFaceRim`       | boolean / map | Top face covers the 2-pixel rim (`RIGID`).                             |

Shulker boxes evaluate the closed/world/ceiling facing shapes with an `open` pseudo-state. Blocks with no collision and no support-shape override report `false` for every flag.

### Solid render: `block.solid-render`

| Field         | Type          | Rule                                                                                                                                                                                                                        |
| ------------- | ------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `solidRender` | boolean / map | `false` when `canOcclude` is false. Blocks that do not override shape methods are `true`. Otherwise the occlusion shape is evaluated per state and the value is `isFullShape(occlusionShape)`. Fallback: `!isNonFullShape`. |

This is also the value that blocks beacon beams.

### Connections: `block.connections`

Uses the horizontal support-shape faces, the `fences`, `fence_gates`, `walls` tags and `Block.isExceptionForConnection()` (classes, blocks and tags).

| Field             | Type          | Rule                                                                                                   |
| ----------------- | ------------- | ------------------------------------------------------------------------------------------------------ |
| `fenceAttachable` | boolean / map | Full support face per state (unless the block is a connection exception), or the fence/fence-gate tag. |
| `wallAttachable`  | boolean / map | Full support face per state (unless an exception), or the wall/pane/fence-gate tag.                    |
| `paneAttachable`  | boolean / map | Full support face per state (unless an exception), or the wall/pane tag (including `IronBarsBlock`).   |

### Material: `block.material`

| Field                         | Type    | Rule                                                                                                                           |
| ----------------------------- | ------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `liquid`                      | boolean | `.liquid()` or the `Properties.liquid` default.                                                                                |
| `replaceable`                 | boolean | `.replaceable()` or the property default. This builder flag is replaced by the effective value from `block.replaceable` below. |
| `requiresCorrectToolForDrops` | boolean | `.requiresCorrectToolForDrops()` or the property default.                                                                      |
| `hasLootTable`                | boolean | `true` unless `.noLootTable()`.                                                                                                |
| `ignitedByLava`               | boolean | `.ignitedByLava()` or the property default.                                                                                    |

### Replaceable: `block.replaceable`

Evaluates `canBeReplaced(BlockState, BlockPlaceContext)` for a different block placed into the same position: no secondary use, no clicked-block replacement, and an item stack that is not this block. Same-block stacking (slabs, candles, pickles) is not represented. Conditions are evaluated per state; states that cannot be resolved keep the builder flag.

| Field         | Type          | Rule                                                                                                                 |
| ------------- | ------------- | -------------------------------------------------------------------------------------------------------------------- |
| `replaceable` | boolean / map | `true` when a different block can replace the state. Snow layer 1 is true; slabs, candles and scaffolding are false. |

### Lava replacement: `block.replaceable-by-lava`

| Field               | Type          | Rule                                                                                                                                                |
| ------------------- | ------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `replaceableByLava` | boolean / map | `false` for `end_gateway`/`end_portal` and blocks with no legacy-solid value. Otherwise the builder `replaceable` flag or `!legacySolid` per state. |

### Random ticks: `block.random-ticks`

| Field         | Type          | Rule                                                                                                                                                                                              |
| ------------- | ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `randomTicks` | boolean / map | Weathering variants: true unless waxed and not oxidized. Otherwise, if the class overrides `isRandomlyTicking`, the method is evaluated per state; failures use the static `.randomTicks()` flag. |

### Fire: `block.fire`

| Field        | Type   | Rule                                                                                                                                                   |
| ------------ | ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `igniteOdds` | number | `FireBlock.bootStrap().setFlammable(block, ignite, burn)`; `Blocks.<color collection>.forEach(setFlammable)` expands every color variant. Default `0`. |
| `burnOdds`   | number | Same calls; default `0`.                                                                                                                               |

### Contact damage: `block.damage`

Direct damage from `entityInside` or `stepOn`, per contact tick. Vanilla invulnerability cooldowns still apply; the field is not a damage-per-second rate.

| Field               | Type                  | Rule                                                                                                                                                                                  |
| ------------------- | --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `contactDamage`     | number / map          | `cactus` and `magma_block` 1; lit `campfire` 1 and lit `soul_campfire` 2; `fire` 1 and `soul_fire` 2; `sweet_berry_bush` 1 when `age>0`; `lava` and `lava_cauldron` 4. `0` otherwise. |
| `contactDamageType` | string / `null` / map | The damage source name without a namespace: `cactus`, `hot_floor`, `campfire`, `in_fire`, `sweet_berry_bush`, `lava`; `null` when `contactDamage` is `0`.                             |

Entity guards are not part of the block field: magma only hurts living entities that are not stepping carefully, campfire only living entities, sweet berries skip foxes and bees and need horizontal movement, and fire/lava skip fire-immune entities. Wither rose and powder snow apply effects rather than direct damage and are not covered.

### Interactions: `block.interactions`

| Field             | Type          | Rule                                                                                            |
| ----------------- | ------------- | ----------------------------------------------------------------------------------------------- |
| `obstructsCactus` | boolean / map | `legacySolid` per state, or `true` for lava (`CactusBlock.canSurvive` treats lava as blocking). |

### Grass survival: `block.grass`

| Field        | Type          | Rule                                                                                                                                                                                                                                                                                                                                               |
| ------------ | ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `killsGrass` | boolean / map | Reads `SpreadingSnowyBlock.canStayAlive`: the parsed snow-layer exemption, whether a full fluid kills, and the parsed light comparison (`LightEngine.getLightDampeningInto` direction and threshold). The light merge and shape occlusion stay in the module; an unparseable method falls back to snow layer 1, full fluid, and dampening `>= 15`. |

### Sound: `block.sound`

| Field       | Type         | Rule                                                                                                                                                                                                                                                                                                                                                             |
| ----------- | ------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `soundType` | string / map | `.sound(...)`/`.noSound()` with constants; otherwise inferred from a `BlockSetType`/`WoodType` reference in the field; otherwise the `Properties.soundType` default (`stone`). A `getSoundType(BlockState)` override is evaluated per state; otherwise the builder value is used. `BlockSetType`/`WoodType` constructors are read from their decompiled sources. |

### Map color: `block.map-color`

| Field      | Type         | Rule                                                                                                                                                                                                                                                                                                                              |
| ---------- | ------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `mapColor` | string / map | `.mapColor(...)` constants, state functions/ternaries and weathering-state switches; color variants resolve dye placeholders. Waterloggable non-full blocks use the support-shape `topFaceFull` per state: water where the top face is open, matching `MapItem.getCorrectStateForFluidBlock`. Default `MapColor.NONE` → `"none"`. |

Variant resolution follows references between collection fields (for example a weathering switch that delegates to a base block), with a visited set to avoid cycles.

### Instrument: `block.instrument`

| Field        | Type   | Rule                                                                                                                                   |
| ------------ | ------ | -------------------------------------------------------------------------------------------------------------------------------------- |
| `instrument` | string | `.instrument(...)` constants, default `NoteBlockInstrument.HARP` → `"harp"`. Weathering variants use the switch value for their state. |

### Light: `block.light`

| Field           | Type         | Rule                                                                                                                                                                                                                                                                                          |
| --------------- | ------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `lightEmission` | number / map | `.lightLevel(...)` literals, constants, lambdas, ternaries and switches. The evaluator binds lambda parameters, resolves helper methods/constants, and enumerates the state properties the expression reads. If nothing resolves, the maximum literal in the expression is used. Default `0`. |

### Spawn rules: `block.is-valid-spawn`

| Field          | Type              | Rule                                                                                                                                                                                                                                                |
| -------------- | ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `spawnable`    | boolean / map     | Explicit `.isValidSpawn(...)` predicates become `true`/`false`; entity checks move to `spawnableFor`. Without an override: support shape has a full top face and `lightEmission < 14` per state.                                                    |
| `spawnableFor` | `null` / string[] | `null` when the rule is not entity-specific; otherwise entity ids from `EntityTypes.<X>` references, without the default namespace. A `"fireImmune"` entry represents `.fireImmune()` predicates. `spawnable` is `false` for both restricted forms. |

### Light traits: `block.light-traits`

| Field                        | Type          | Rule                                                                                                                                                                                                                           |
| ---------------------------- | ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `lightDampening`             | number / map  | `getLightDampening()` when the class overrides it; otherwise `15` when the occlusion shape is full, `0` when skylight propagates, and `1` otherwise. Evaluated per state; properties that do not change the value are dropped. |
| `blocksSkylight`             | boolean / map | `!propagatesSkylightDown()`, including the fluid-empty and class overrides. Evaluated per state.                                                                                                                               |
| `usesShapeForLightOcclusion` | boolean       | The class overrides `useShapeForLightOcclusion`.                                                                                                                                                                               |

### World traits: `block.class-traits`

| Field            | Type    | Rule                                                                                                                                                                                                                                                   |
| ---------------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `waterloggable`  | boolean | Class implements `SimpleWaterloggedBlock`.                                                                                                                                                                                                             |
| `hasBlockEntity` | boolean | Class implements `EntityBlock`.                                                                                                                                                                                                                        |
| `fallingBlock`   | boolean | Class implements `Fallable`: `FallingBlock` subclasses, `BrushableBlock` (suspicious sand/gravel) and `SpeleothemBlock` (pointed dripstone and its subclasses). A class trait, not a per-state guarantee: pointed dripstone only falls in some states. |

### Container: `block.container`

| Field          | Type    | Rule                                                                                                                                                                                            |
| -------------- | ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `hasContainer` | boolean | The block implements `WorldlyContainerHolder` (composter), or the class created by its `newBlockEntity` implements `Container`. This is the vanilla `HopperBlockEntity.getBlockContainer` test. |

### Pistons: `block.push`

| Field          | Type                        | Rule                                                                                                                                                                                      |
| -------------- | --------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pushReaction` | string                      | `.pushReaction(...)` constant; `"push_pull"` by default in 26.3+ (`"normal"` in 26.2).                                                                                                    |
| `pushable`     | boolean / map               | `false` for unbreakable/immoveable/popped/block-entity blocks; the obsidian family is pinned in 26.2 and `IMMOVEABLE` in 26.3+; pistons are `extended=false: true, extended=true: false`. |
| `sticky`       | boolean / map / `"partial"` | `"partial"` for blocks named in `PistonStructureResolver.isSticky`; pistons are `extended=false: true, extended=true: false`; otherwise pushable with a pull-capable reaction.            |

### Suffocation: `block.suffocation`

| Field         | Type          | Rule                                                                                                                                                                                                                           |
| ------------- | ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `suffocating` | boolean / map | Explicit `.isSuffocating(...)` predicate wins. Otherwise the `causes_suffocation` tag **and** a full collision cube per state. Shulker boxes follow that rule in 26.3+; 26.2 has no tag and keeps the block-entity `open` map. |

### Hopper item pickup: `block.hopper-item-pickup`

| Field                    | Type          | Rule                                                                                                                                                                                                                                                        |
| ------------------------ | ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `blocksHopperItemPickup` | boolean / map | Whether a hopper directly below cannot pick up item entities above this block: `hasContainer`, or a full collision cube that is not in the `does_not_block_hoppers` tag (beehives). Container entities in the space above are not part of this block field. |

### Redstone: `block.redstone`

| Field                   | Type                      | Rule                                                                                                                                                                           |
| ----------------------- | ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `conductsRedstone`      | boolean / map             | Explicit `.isRedstoneConductor(...)` wins; otherwise the per-state full collision cube. The class-level full-shape check remains as a fallback when shapes were not evaluated. |
| `redirectsRedstoneDust` | boolean / `"directional"` | `shouldRedstoneWireConnectTo` override: `true` for `RedstoneWireBlock`, otherwise `"directional"`; without the override, mirrors `isSignalSource`.                             |
| `emitsRedstonePower`    | boolean                   | Class overrides `isSignalSource`.                                                                                                                                              |
| `redstoneReaction`      | string                    | What `neighborChanged` does with a neighbour signal: `shape`, `full`, `scheduled`, `block_entity` or `none`.                                                                   |

The reaction follows `neighborChanged` into the methods it calls, including blocks that delegate (`RailState` for rails, `DefaultRedstoneWireEvaluator` for redstone wire). `shape` and `full` come from the `Level.setBlock` flags: bit 1 sends a neighbour block update, bit 16 suppresses the shape update, and `setBlockAndUpdate` is flag 3. `shape` means the state is rewritten immediately with the neighbour bit clear, `full` means the write includes it, `scheduled` means a tick does the write, and `block_entity` means the block reacts but only changes block-entity data, as command, structure and test blocks do.

### Comparator: `block.comparator`

| Field              | Type                                | Rule                                                                                                                                                                                                                                                                                                                    |
| ------------------ | ----------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `comparatorOutput` | number / `[[min,max]]` / map / null | Exact per-state value when `getAnalogOutputSignal` is one state expression, a number when that expression never depends on state, a numeric set with one `[[min, max]]` interval when the value comes from the level, a block entity or an entity, and `null` when the class does not override `hasAnalogOutputSignal`. |

`getAnalogOutputSignal` is evaluated per state with the block schema when it is one expression built from state values, constants and same-class helpers. Cake (bites 0-6) gives `{"bites=0":14,...,"bites=6":2}`, a composter a map of 0-8, a respawn anchor a map of `0,3,7,11,15`, and a candle cake the constant `14`. A barrel or a furnace gives the interval `[[0, 15]]` because the value depends on inventory contents. Command blocks and detector rails give `[[0, 2147483647]]`: their command success count is not limited to 15. Shelves give `[[0, 7]]` (three item bits) and chiseled bookshelves `[[0, 6]]` (last interacted slot + 1).

### Tags: `block.tags`

| Field                 | Type     | Rule                                                                       |
| --------------------- | -------- | -------------------------------------------------------------------------- |
| `blockTags`           | string[] | Inverted block tag map for the block id, without the default namespace.    |
| `dragonImmune`        | boolean  | `dragon_immune` tag.                                                       |
| `witherImmune`        | boolean  | `wither_immune` tag.                                                       |
| `preferredToolType`   | string   | `mineable/pickaxe                                                          | axe     | shovel | hoe                                                                | sword`tag, first match in that order;`null` when no tool tag. |
| `requiredToolTier`    | string   | `needs_netherite                                                           | diamond | iron   | stone_tool`tag, first match in that order;`null` when no tier tag. |
| `washedAwayByFluids`  | boolean  | `washed_away_by_fluids` tag, unless the class is a `LiquidBlockContainer`. |
| `climbable`           | boolean  | `climbable` tag.                                                           |
| `resetsFallDamage`    | boolean  | `fall_damage_resetting` tag.                                               |
| `obstructsTreeGrowth` | boolean  | Not in `air` and not in `replaceable_by_trees`.                            |

### Fluid flow: `block.fluid-flow`

| Field             | Type          | Rule                                                                                                                                    |
| ----------------- | ------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `blocksFluidFlow` | boolean / map | 26.3+: membership in `blocks_fluid_flow`. When that tag is absent (26.2), `legacySolid` per state, excluding cobweb and bamboo sapling. |

### Placement conditions: `block.placement-conditions`

Summarizes `canSurvive`/`mayPlaceOn` as an AND of clauses, where each clause is an OR of neighbour terms.

| Field                 | Type                | Rule                                                                                                                                                                              |
| --------------------- | ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `placementConditions` | object / map / null | An array of clauses; each clause is an array of terms. `[]` means no restriction, a condition map holds one array per state, and `null` means the source could not be summarized. |

Each term is `{ relation?, predicate, negated? }`:

| Key         | Meaning                                                                                   |
| ----------- | ----------------------------------------------------------------------------------------- |
| `relation`  | Neighbour the check applies to. Absent means the placed block's own position.             |
| `predicate` | The check itself, read from the vocabulary below.                                         |
| `negated`   | The predicate must not hold. Comparisons carry the opposite operator instead (`light<8`). |

Relations:

| Relation                         | Neighbour                                                   |
| -------------------------------- | ----------------------------------------------------------- |
| `below`, `above`                 | The block directly below or above.                          |
| `north`, `east`, `south`, `west` | That horizontal neighbour.                                  |
| `sides`                          | Any of the four horizontal neighbours.                      |
| `adjacent`                       | Any of the six neighbours.                                  |
| `attached`                       | The block this block is attached to, from its facing state. |

Predicates:

| Predicate                                                      | Meaning                                                                                      |
| -------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| `air`                                                          | `isEmptyBlock` at the neighbour (or own position).                                           |
| `solid`, `liquid`, `water`, `lava`, `empty`, `sky`             | The neighbour state, fluid or line of sight check with that name.                            |
| `solidRender`                                                  | The neighbour's `isSolidRender()` check (full occlusion shape).                              |
| `self`                                                         | The neighbour is the same block, as for the two halves of a door.                            |
| `block=x`                                                      | The neighbour is that block.                                                                 |
| `tag=x`                                                        | The neighbour is in that block tag.                                                          |
| `fluidTag=x`                                                   | The neighbour's fluid is in that fluid tag.                                                  |
| `topFaceFull`, `topFaceCenter`, `topFaceRim`                   | Support shape covers the top face fully, its 2×2 center, or its 2-pixel rim (`SupportType`). |
| `bottomFaceFull`, `bottomFaceCenter`                           | Same for the bottom face.                                                                    |
| `sideFaceFull`                                                 | Same for the side face; only the north face is measured.                                     |
| `full`, `center`, `rim`                                        | Coverage of the face this block attaches to; used with `attached`.                           |
| `topFaceCollision`, `bottomFaceCollision`, `sideFaceCollision` | The collision shape touches that face.                                                       |
| `light>=n`                                                     | Light level at the placed position.                                                          |
| `igniteOdds>0`, `burnOdds>0`                                   | Fire odds of the neighbour.                                                                  |

Sugar cane, as an example: the block below must be itself or a support, and either itself, a side-tagged support, or a side fluid-tagged support.

```json
[
  [
    { "relation": "below", "predicate": "self" },
    { "relation": "below", "predicate": "tag=supports_sugar_cane" }
  ],
  [
    { "relation": "below", "predicate": "self" },
    { "relation": "sides", "predicate": "fluidTag=supports_sugar_cane_adjacently" },
    { "relation": "sides", "predicate": "tag=supports_sugar_cane_adjacently" }
  ]
]
```

The condition holds when every clause has at least one term that holds. `null` is unknown, not a failed check:

```ts
const allowed = conditions !== null && conditions.every(clause => clause.some(term => holds(term)));
```

Multiface, chorus and scaffolding blocks use a coarse family summary that omits per-face and distance rules.

### Item presence: `block.item-presence`

| Field          | Type    | Rule                                                                                                                                                                                                                                       |
| -------------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `existsAsItem` | boolean | The block id appears in `BlockItemIds`, including expanded color and weathering collections. A `BlockIds`-only registration is false even if a block item is registered elsewhere (brittle ice is true because `BlockItemIds` carries it). |

### Loot table: `block.loot-table`

| Field               | Type    | Rule                                                                                             |
| ------------------- | ------- | ------------------------------------------------------------------------------------------------ |
| `requiresSilkTouch` | boolean | The block's own item drop is silk-touch gated in its block loot table. Other drops do not count. |

### Generation: `block.worldgen` and `block.structure-generation`

| Field                   | Type    | Rule                                                                                                                                                                                                                                                                               |
| ----------------------- | ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `generatesNaturally`    | boolean | The block id appears in worldgen data (terrain rules, block state providers, features and configured features), in a structure template or processor output, or among the `Blocks` fields a feature, structure processor, tree decorator or structure piece class file references. |
| `generatesInStructures` | boolean | The block id appears in a `data/minecraft/structure(s)/**.nbt` palette or jigsaw `final_state`, or in a processor list `output_state`; template markers such as `jigsaw` and `structure_block` are excluded.                                                                       |

`generatesInStructures` is always a subset of `generatesNaturally`. Neither field means the block is obtainable: bedrock generates naturally and drops nothing.

Worldgen code that places blocks without naming them in data is found by its type, not by a list: `block.worldgen` reads the `Blocks` fields referenced by the class files of every `Feature`, `StructureProcessor`, `TreeDecorator` and `StructurePiece` under `net/minecraft/world/level/levelgen`, nested classes included. A feature that places from a block tag instead of a constant contributes that tag's blocks, except tags whose id marks them as inputs (`*replaceable*`). Only class headers are read, so this costs no decompilation, and a class that places blocks through data providers names no block and adds nothing. That covers `block_age` weathering (`crying_obsidian`, the `mossy_stone_brick_*` family), chorus growth, sculk spreading, bee nests, shelf mushrooms, and the blocks of the nether fortress, bastion, ocean monument and stronghold, which are built by code rather than templates. Two short lists in `src/features/blocks/modules/generation.ts` correct what the scan cannot express: `GROWN_BLOCKS` (chorus, sculk, resin clumps — grown from an already generated block by block classes and block entities no feature names) and `NOT_WORLDGEN_BLOCKS` (the End portal and gateway, which only appear after the dragon fight, and `stone_stairs`, which `BlackstoneReplaceProcessor` only names as an input). A template or worldgen file that really places one of them wins over the list. Tag ids, feature type names, template markers and the blocks features merely replace or sit on (`blocks`, `can_be_placed_on`, `valid_blocks`, `accepted_neighbors`) are ignored, so `end_gateway`, `beehive` and `torchflower` stay false while their generating counterparts count. The one exception is a `random_block` provider: its `blocks` field — a tag or a list of ids — is what the feature places, so a tag there is expanded (`#minecraft:corals` gives the coral plants and fans).

### Experience: `block.experience`

| Field    | Type                   | Rule                                                                                                                                                                                                                                                                     |
| -------- | ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `xpDrop` | number / `[[min,max]]` | A direct `new DropExperienceBlock(ConstantInt.of(n) / UniformInt.of(min,max), ...)` initializer, a `DropExperienceBlock` subclass constructor, or a `spawnAfterBreak` override (`tryDropExperience`, or `popExperience` with a literal/random-sum count); `0` otherwise. |

## Notes

- The property chain starts from the defaults declared in `BlockBehaviour.Properties`, so a missing builder call yields the vanilla default.
- Inherited properties (`ofLegacyCopy`/`ofFullCopy`) are copied before local setters, so local calls override the base.
- Builder helper methods in `Blocks.java` that return `Properties` or a registered block are inlined, including their arguments.
- State-dependent fields are built with `buildConditionalMap`; equivalent state values are collapsed (`axis`, horizontal `facing`, pipes). See [conditions.md](conditions.md).

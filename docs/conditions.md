# Condition maps

Block and entity values can depend on block state or entity variants. Instead of separate rows, the same field becomes a nested object keyed by `name=value` conditions.

```json
{
  "collisionTop": {
    "type=top": 16,
    "type=bottom": 8,
    "type=double": 16
  }
}
```

## Reading a condition map

- Every key has the form `property=value`. Nested keys chain conditions: `{ "facing=up": { "waterlogged=false": 16 } }`.
- A leaf is the value for the states matching the whole path.
- Conditions that never change the value are removed. A field that is uniform becomes a plain value, not a one-key object.
- Keys are ordered by the block's state-schema order, with some fixed orderings (`facing` up/down first, `waterlogged` true/false first, `context` first, `connections` where the pipe sides were).
- To resolve a state, walk the condition names in any order and use the first matching branch. The map is canonical; each state has exactly one leaf.

## Canonical keys

Some state properties are collapsed to the spellings used in the output:

| Java state                                    | Output key                         |
| --------------------------------------------- | ---------------------------------- |
| `axis=x` / `axis=z`                           | `axis=horizontal`                  |
| `axis=y`                                      | `axis=vertical`                    |
| horizontal `facing` (`north/east/south/west`) | `facing=sideways`                  |
| pipe sides (`north/east/south/west` booleans) | `connections=none/single/opposite` |
| collision context                             | `context=<kind>`                   |

`connections` is `none` with no side, `single` with one or two adjacent sides, and `opposite` for opposite sides or three or more. The raw side properties are not reported.

## Collision contexts

Collision shapes are evaluated in contexts, so a field can be nested by `context`:

| Context                    | Meaning                                                                                                              |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `above`                    | A shape sampled from above (the normal/outermost collision).                                                         |
| `level`                    | A shape sampled from the same level, used by blocks whose collision depends on neighbours (for example scaffolding). |
| `below`, `placement`       | Positional contexts.                                                                                                 |
| `entity` / entity profiles | Shapes that differ for an entity, such as a passenger or a specific hitbox.                                          |

When a block never reads the level or an entity, the `context` key is absent. When it does, every context that was evaluated appears. `null` means the shape is empty in that context.

## Non-schema pseudo-states

Some values depend on data that is not in the block state or entity variant schema. These are encoded as normal conditions:

- Shulker boxes: `open=false` / `open=true`. Closed boxes have a full shape and full collision; open boxes have a lid shape and do not suffocate or conduct.
- Zombie family: `leader=false` / `leader=true` on `maxHealth`. A leader zombie spawns with a 2x-5x max-health multiplier.
- Leashable sulfur cubes: `hasBodyItem=false` / `hasBodyItem=true`.
- Salmon: `variant=small` / `variant=medium` / `variant=large` on `width`, `height` and `eyeHeight`.
- Pufferfish: `puffState=0` / `puffState=1` / `puffState=2` on `width`, `height` and `eyeHeight`.
- Cube mobs: `size=1/2/4` or `size=1/2` on dimensions, health, armor, attack damage and XP.

## Variant rows

Color and weathering variants are **rows**, not conditions: `white_wool`, `exposed_copper`, `waxed_weathered_copper_bars`. Their shared properties are copied from the collection field and then specialized per variant (for example `mapColor`, `instrument`, `lightEmission`).

Baby and size variants are conditions on the same row, because the entity id is the same.

## Collision extents

Collision values are in pixels in the block's 0-16 coordinate space. They are not clamped, so shapes outside the block can be negative or above 16.

| Field                  | Contents                                                                                                                   |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `collisionSide`        | Every surface coordinate along x or z: a number or a sorted array.                                                         |
| `collisionTop`         | Every surface coordinate along y, including internal surfaces.                                                             |
| `collisionBottom`      | Every surface coordinate below the block (the lower set of y surfaces).                                                    |
| `outerCollisionSide`   | Per sampled line, the outermost extent from either side face: `max(x)` and `16 - min(x)` (or z). A number or sorted array. |
| `outerCollisionTop`    | Outer extent from `y=0`: the topmost `maxY`.                                                                               |
| `outerCollisionBottom` | Outer extent from `y=16`: `16 - minY`.                                                                                     |

`outerCollisionTop`/`outerCollisionBottom` use the same recursive shape as the inner fields. A value of `null` means there is no collision surface in that direction. `locational` on `outerCollisionSide` or `collisionSide` means the side extent is translated by world position and cannot be expressed as a fixed value; vertical extents and face flags remain available.

## Other recursive values

- `hasCollision`, `fullCube`, `topFaceCollision`, `bottomFaceCollision`, `sideFaceCollision`: a boolean or a condition map; an empty collision shape is `hasCollision: false`. `hasCollision` uses the same conditions as the collision extents, including `context`.
- `fenceAttachable`, `wallAttachable`, `paneAttachable`, `replaceable`: a boolean or condition map. Connection flags use the per-state support shape; `replaceable` means another block can replace the state.
- `soundType`: a string or condition map from a per-state `getSoundType` override.
- `lightEmission`, `comparatorOutput`: a number or a condition map of numbers. `comparatorOutput` is a numeric set instead when runtime data decides the value, and `null` when the block never emits.
- `mapColor`: a color string or a condition map of strings.
- `pushable`, `sticky`: a boolean or a condition map; pistons use `extended`. `sticky` is also `"partial"` for slime and honey blocks.
- `placementConditions`: an array of ANDed clauses, each an array of ORed terms, or a condition map of those; `null` when unresolved; see the `block.placement-conditions` entry in [blocks.md](blocks.md).
- `maxHealth`, `xpDrop`: a number, a numeric set, or a condition map of those.
- `hazardImmunities`, `blockTags`, `itemTags`, `creativeTabs`: plain arrays, never conditional.

## Numeric sets

Range fields (`comparatorOutput`, `maxHealth`, `xpDrop`) hold a fixed number or the outcomes of a random roll. A top-level array is always a union, and each member is either an exact number or a `[min, max]` interval:

- `20` — one fixed value.
- `[20, 40]` — two exact values, not an interval.
- `[[20, 40]]` — one continuous interval.
- `[20, [40, 100], 150]` — exact 20, interval 40–100, exact 150.

The canonical form converts every member to an interval, sorts and merges overlapping or touching intervals, deduplicates, and serializes a lone exact value as a plain number. Sets model possible values, not probabilities. Collision extent arrays such as `collisionSide` are coordinate lists, not numeric sets.

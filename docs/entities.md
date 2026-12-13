# Entities

An entity row is produced for every field in `EntityTypes.java` whose type is `EntityType<Impl>` and that is registered with the entity type id constant:

```java
public static final EntityType<Zombie> ZOMBIE = register(
   EntityTypeIds.ZOMBIE,
   Builder.of(Zombie::new, MobCategory.MONSTER).sized(0.6F, 1.95F).eyeHeight(1.74F)
);
```

The entity id comes from `EntityTypeIds`; the name from `entity.minecraft.<id>`. The implementation class is used to read the class hierarchy. `shared.entity-classes` decompiles every class extending `LivingEntity` so modules can inspect behavior overrides.

Modules run in dependency order. Fields written by more than one module:

| Field                                    | Owners in order                                                             |
| ---------------------------------------- | --------------------------------------------------------------------------- |
| `width`, `height`, `eyeHeight`           | `entity.registry` (base builder values), `entity.variants` (baby/size maps) |
| `maxHealth`                              | `entity.health`, `entity.variants` (size families, leader)                  |
| `baseArmor`, `baseAttackDamage`          | `entity.attributes`, `entity.variants` (size families)                      |
| `ridesInBoats`, `rideable`, `saddleable` | `entity.traits`, `entity.variants` (baby)                                   |
| `shearable`                              | `entity.behavior`, `entity.variants` (baby)                                 |

Field order follows `ENTITY_PROPERTIES` in `src/features/entities/properties.ts`.

## Field reference

### Registry: `entity.registry`

| Field         | Type   | Rule                                                                    |
| ------------- | ------ | ----------------------------------------------------------------------- |
| `id`          | string | The `EntityTypeIds` id, without the default `minecraft:` namespace.     |
| `name`        | string | `entity.minecraft.<id>` in the language map. Missing names fail loudly. |
| `mobCategory` | string | First `MobCategory` field in the builder, lowercased; fallback `misc`.  |
| `width`       | number | `.sized(width, height)`; rounded to 6 decimals.                         |
| `height`      | number | `.sized(width, height)`.                                                |
| `eyeHeight`   | number | `.eyeHeight(e)`; defaults to `height × 0.85`.                           |

The parser also records the builder flags used by `entity.flags` (`fireImmune`, `noSummon`, `noSave`) and the `immuneTo(BlockTags.X)` hazard tags.

### Attributes: `entity.attributes`

Living entities only. Values come from `DefaultAttributes` when the entity type has an entry, else from the entity class's `createAttributes()` chain. Base suppliers are followed through `AttributeSupplier` subclasses, and attributes with no explicit value use the default declared in `Attributes.java`. Only attributes added by the chain are reported.

| Field                     | Type            | Rule                               |
| ------------------------- | --------------- | ---------------------------------- |
| `baseArmor`               | number / map    | `Attributes.ARMOR`.                |
| `baseAttackDamage`        | number / map    | `Attributes.ATTACK_DAMAGE`.        |
| `baseAttackKnockback`     | number          | `Attributes.ATTACK_KNOCKBACK`.     |
| `stepHeight`              | number (blocks) | `Attributes.STEP_HEIGHT`.          |
| `baseMovementSpeed`       | number          | `Attributes.MOVEMENT_SPEED`.       |
| `baseFollowRange`         | number (blocks) | `Attributes.FOLLOW_RANGE`.         |
| `baseKnockbackResistance` | number          | `Attributes.KNOCKBACK_RESISTANCE`. |
| `baseJumpStrength`        | number          | `Attributes.JUMP_STRENGTH`.        |
| `baseFlyingSpeed`         | number          | `Attributes.FLYING_SPEED`.         |
| `baseSafeFallDistance`    | number (blocks) | `Attributes.SAFE_FALL_DISTANCE`.   |

These are type-level base values. Per-instance `getAttribute(...).setBaseValue(...)` calls in constructors are not read: horse movement speed and jump strength rolls, panda gene speed, baby goat attack damage and killer rabbit armor report the declared base instead.

### Flags: `entity.flags`

| Field              | Type     | Rule                                                                                                                    |
| ------------------ | -------- | ----------------------------------------------------------------------------------------------------------------------- |
| `fireImmune`       | boolean  | Builder `.fireImmune()`.                                                                                                |
| `summonable`       | boolean  | Not `.noSummon()`.                                                                                                      |
| `savedOnReload`    | boolean  | Not `.noSave()`.                                                                                                        |
| `living`           | boolean  | Class extends `LivingEntity`.                                                                                           |
| `hasContainer`     | boolean  | Class implements `Container`; the vanilla hopper source-entity test.                                                    |
| `hazardImmunities` | string[] | Blocks in the resolved tags passed to builder `.immuneTo(BlockTags.X)`, without the default namespace; `[]` when empty. |

### Behavior: `entity.behavior`

| Field                | Type          | Rule                                                                                                                                                      |
| -------------------- | ------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `shearable`          | boolean / map | Class implements `Shearable`; `false` for babies.                                                                                                         |
| `leashable`          | boolean / map | `Mob` only. `canBeLeashed` overrides: true/false; `hasBodyItem` → `hasBodyItem=false/true`; `instanceof Enemy` → not an `Enemy`. Default: not an `Enemy`. |
| `breathesUnderwater` | boolean / map | `can_breathe_under_water` entity tag; `canBreatheUnderwater` overrides return true/false or `hasBodyItem`/`isBaby` conditions.                            |
| `hurtByWater`        | boolean       | `isSensitiveToWater` returns true.                                                                                                                        |
| `opensDoors`         | boolean       | Class chain calls `setCanOpenDoors(true)`.                                                                                                                |
| `picksUpItems`       | boolean       | Player, or class chain calls `setCanPickUpLoot` / overrides `canPickUpLoot` with anything but a constant `false`.                                         |

### Max health: `entity.health`

| Field       | Type                   | Rule                                                                                                                                                                                                                          |
| ----------- | ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `maxHealth` | number / `[[min,max]]` | Living entities only. Horse family reads the `generateMaxHealth` expression and its `applyAsInt` bounds → `[[15, 30]]`. Otherwise the `MAX_HEALTH` value resolved from `DefaultAttributes`/`createAttributes`; fallback `20`. |

### Traits: `entity.traits`

| Field          | Type    | Rule                                                                                                                             |
| -------------- | ------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `undead`       | boolean | `minecraft:undead` entity tag.                                                                                                   |
| `bucketable`   | boolean | Class implements `Bucketable`.                                                                                                   |
| `ridesInBoats` | boolean | Living, `isPushable()` not overridden to always return `false`, not in `cannot_be_pushed_onto_boats`, and width < `1.375`.       |
| `rideable`     | boolean | Class implements `PlayerRideable` or `ItemSteerable`, or overrides `getControllingPassenger` to return a `Player` (Happy Ghast). |
| `saddleable`   | boolean | `minecraft:can_equip_saddle` entity tag.                                                                                         |

### Experience: `entity.experience`

| Field    | Type                         | Rule                                                                                                                                                                                                                                                                                                                                                                                             |
| -------- | ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `xpDrop` | number / `[[min,max]]` / map | Living non-player entities. Size families read `this.xpReward` from `setSize` (slime/magma: `size`) or `getBaseExperienceReward` baby branches (sulfur: size 1 → `0`, size 2 → `[[1, 2]]`); ender dragon reads the awarded `xpCount` in `tickDeath` (`[500, 12000]`); animal `getBaseExperienceReward` of `1 + random.nextInt(3)` → `[[1, 3]]`; else the first `this.xpReward = N`; default `0`. |

### Variants: `entity.variants`

| Field                           | Type                 | Rule                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| ------------------------------- | -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `width`, `height`, `eyeHeight`  | number / map         | Baby dimensions when the class has a `DATA_BABY_ID` field and does not disable babyhood with `canBeABaby()` returning `false`. `BABY_*` `EntityDimensions` constants are evaluated (`scalable`, `fixed`, `withEyeHeight`, `scale`, `withAttachments`); fallback is 50% of the base. Size families come from `setSpawnSize` and `getDefaultDimensions().scale(getSize())`: slime/magma `size=1/2/4`, sulfur `size=1/2`. A `getDefaultDimensions` override that scales by a variant getter or state switch adds `variant=` or the getter's key, for example salmon `variant=small/medium/large` and pufferfish `puffState=0/1/2`. |
| `maxHealth`                     | number / range / map | Size-family health from `setCubeMobHealth` (slime/magma: `size²`; sulfur: `4 × size`). `leader` field → `leader=false` uses the normal health, `leader=true` uses `[[40, 100]]`.                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `baseArmor`, `baseAttackDamage` | number / map         | Size-family attribute assignments in `setSize`: slime/magma attack damage is `size`, magma armor is `size × 3`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `ridesInBoats`                  | boolean / map        | Recomputed per baby/size width.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `rideable`                      | boolean / map        | `false` for babies.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `saddleable`                    | boolean / map        | `false` for babies.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `shearable`                     | boolean / map        | `false` for babies.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |

All baby/size/leader values are condition maps (`baby=false`, `size=2`, `leader=true`); see [conditions.md](conditions.md).

## Notes

- The class hierarchy is built from class-file headers under `net/minecraft/world/entity/`, so interface checks (`Bucketable`, `Shearable`, `PlayerRideable`, …) and method overrides work without decompiling every class.
- `DefaultAttributes` is preferred over per-class `createAttributes` when both exist.
- A registration without `.sized(...)` is skipped by the parser and has no row.
- Hardcoded families: the survival-unobtainable item list in [items.md](items.md). New content with the same behavior needs a code update.

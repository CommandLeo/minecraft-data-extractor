# Items

An item row is produced for every field in `Items.java` whose type is `Item`, `ColorCollection` or `WeatheringCopperCollection`. The id comes from `ItemIds`/`BlockItemIds`; color and weathering collections expand into one row per variant. Item rows are flat: no condition maps.

The row is built from:

1. **Builder chain:** every method invocation in the field initializer and in the `Items.java` helper methods it calls, in source order. Modules register setters by Java method name (`stacksTo`, `food`, `humanoidArmor`, `component`, …).
2. **Initialization and finalization:** modules can set defaults and compute derived values after the chain.
3. **Apply:** enabled modules write fields. When several modules write the same field, the module later in `itemModules` wins (`item.armor` runs after `item.weapon`).

Field order follows `ITEM_PROPERTIES` in `src/features/items/properties.ts`.

## Field reference

### Registry: `item.registry`

| Field  | Type   | Rule                                                                                                                                                                                    |
| ------ | ------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`   | string | The id resolved from the item's `ItemIds`/`BlockItemIds` argument, without the default `minecraft:` namespace.                                                                          |
| `name` | string | `item.minecraft.<id>.new`, then `item.minecraft.<id>`, or `block.minecraft.<id>` for block items. Music discs append the `jukebox_song` title after `" - "`. Missing names fail loudly. |

### Defaults: `item.game-defaults`

Writes no fields. Provides:

- `defaultMaxStackSize`: `Item.DEFAULT_MAX_STACK_SIZE` (fallback `64`).
- `propertiesMethodStackSizes`: `Properties` methods that imply stack size 1 (durability, tool, armor factories) or call `stacksTo(n)`.
- `baseAttackDamage` and `baseAttackSpeed` from `Player.createAttributes()` and `Attributes.DEFAULT_ATTACK_SPEED`.

### Stack size: `item.stack`

| Field        | Type   | Rule                                                                                                                                                                                    |
| ------------ | ------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `stackSize`  | number | Default `defaultMaxStackSize`. `.stacksTo(n)` wins; otherwise any builder method that implies a method stack (durability/tool/armor) gives `1`; a positive `durability` also gives `1`. |
| `durability` | number | `.durability(n)` sets it directly (and a method stack of `1`).                                                                                                                          |

### Rarity: `item.rarity`

| Field    | Type   | Rule                                                          |
| -------- | ------ | ------------------------------------------------------------- |
| `rarity` | string | `.rarity(Rarity.X)` → lowercased enum name; default `common`. |

### Enchantability: `item.enchantable`

| Field         | Type    | Rule                                                                                                                 |
| ------------- | ------- | -------------------------------------------------------------------------------------------------------------------- |
| `enchantable` | boolean | `.enchantable(...)` sets true. Equipment setters also set it from the material's enchantment value. Default `false`. |

### Fire immunity: `item.fire-resistant`

| Field        | Type    | Rule                                              |
| ------------ | ------- | ------------------------------------------------- |
| `fireImmune` | boolean | `.fireResistant()` builder flag. Default `false`. |

### Explosion immunity: `item.blast-resistant`

| Field             | Type    | Rule                                                                                                                       |
| ----------------- | ------- | -------------------------------------------------------------------------------------------------------------------------- |
| `explosionImmune` | boolean | A `DataComponents.DAMAGE_RESISTANT` component whose value mentions `IS_EXPLOSION`, on `.component` or `.delayedComponent`. |

### Brewing fuel: `item.brewing-fuel`

| Field         | Type    | Rule                                                                     |
| ------------- | ------- | ------------------------------------------------------------------------ |
| `brewingFuel` | boolean | `.brewingFuel()` or membership in the `minecraft:brewing_fuel` item tag. |

### Jukebox song: `item.jukebox`

| Field         | Type   | Rule                                                                                                                              |
| ------------- | ------ | --------------------------------------------------------------------------------------------------------------------------------- |
| `jukeboxSong` | string | `.jukeboxPlayable(JukeboxSongs.X)`; the song id resolved from `JukeboxSongs` is translated through `jukebox_song.minecraft.<id>`. |

### Villager food: `item.villager-food`

| Field                   | Type    | Rule                                  |
| ----------------------- | ------- | ------------------------------------- |
| `villagerFood`          | boolean | `.villagerFood(n)`.                   |
| `villagerFoodNutrition` | number  | The `n` passed to `.villagerFood(n)`. |

### Cooldown: `item.cooldown`

| Field         | Type             | Rule                     |
| ------------- | ---------------- | ------------------------ |
| `useCooldown` | number (seconds) | `.useCooldown(seconds)`. |

### Repair items: `item.repairable`

| Field         | Type     | Rule                                                                                                                                               |
| ------------- | -------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `repairItems` | string[] | `.repairable(Items.X / ItemTags.X / a tag / an item)`, without the default namespace. Tags are resolved through the JAR's item tags at apply time. |

### Equippable: `item.equippable`

| Field           | Type    | Rule                                                                                                          |
| --------------- | ------- | ------------------------------------------------------------------------------------------------------------- |
| `equippable`    | boolean | `.equippable(slot)`, `.equippableUnswappable(slot)`, or an `EQUIPPABLE` data component.                       |
| `equipmentSlot` | string  | Slot from an `EquipmentSlot` constant, or from the factory (`saddle` → saddle, `harness`/`llamaSwag` → body). |

### Waypoint: `item.waypoint`

| Field           | Type    | Rule                                                                                                                  |
| --------------- | ------- | --------------------------------------------------------------------------------------------------------------------- |
| `hidesWaypoint` | boolean | `.addHideAttribute()`, or an `ATTRIBUTE_MODIFIERS` component mentioning `WAYPOINT_TRANSMIT_RANGE` with `-1.0`/`HIDE`. |

### Mob visibility: `item.mob-visibility`

| Field                         | Type     | Rule                                                                                               |
| ----------------------------- | -------- | -------------------------------------------------------------------------------------------------- |
| `loweredMobVisibilityTargets` | string[] | Entity ids passed to `.loweredMobVisibility(EntityTypeIds.X, ...)`, without the default namespace. |

### Food: `item.food`

| Field              | Type    | Rule                                                                                              |
| ------------------ | ------- | ------------------------------------------------------------------------------------------------- |
| `food`             | boolean | `.food(Foods.X)` from the parsed `Foods` table, or an inline `FoodProperties` with nutrition > 0. |
| `foodNutrition`    | number  | Nutrition from `Foods`/`nutrition(n)`.                                                            |
| `foodSaturation`   | number  | `round(nutrition × saturationModifier × 2, 2)`; `Foods.stew` gives a `0.6` modifier.              |
| `foodAlwaysEdible` | boolean | `.alwaysEdible()`; `false` for food without it, `null` when the item is not food.                 |

### Compost: `item.composter`

| Field                  | Type         | Rule                                                                                                          |
| ---------------------- | ------------ | ------------------------------------------------------------------------------------------------------------- |
| `compostable`          | boolean      | Legacy `ComposterBlock.bootStrap()` chance entry, or a modern `compostable` number provider. Default `false`. |
| `compostChance`        | number (0-1) | Provider chance divided by 100, or the legacy table chance.                                                   |
| `compostLevelIncrease` | number       | Always `1` for a successful compost entry.                                                                    |

The legacy table is a fallback: if the item is in it, it wins over the component-derived props.

### Cooking fuel: `item.cooking-fuel`

| Field             | Type           | Rule                                                                  |
| ----------------- | -------------- | --------------------------------------------------------------------- |
| `cookingFuel`     | boolean        | Legacy `FuelValues` burn time, or a modern `cooking` number provider. |
| `cookingBurnTime` | number (ticks) | Burn time from the same source.                                       |

Legacy data is applied first and wins. See [compost and cooking fuel](#compost-and-cooking-fuel).

### Weapon: `item.weapon`

| Field          | Type     | Rule                                                                                                                                           |
| -------------- | -------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `durability`   | number   | Tool material durability, set by the tool/armor equipment helper.                                                                              |
| `enchantable`  | boolean  | Tool material enchantment value > 0.                                                                                                           |
| `repairItems`  | string[] | Tool material repair item.                                                                                                                     |
| `weapon`       | boolean  | A sword/axe/pickaxe/shovel/hoe/spear, mace or trident.                                                                                         |
| `weaponType`   | string   | The builder method (`sword`, `axe`, …) or the item field name for class attributes.                                                            |
| `attackDamage` | number   | `baseAttackDamage + baseline + material.attackDamageBonus`, rounded to 2 decimals. Spears use `baseAttackDamage + material.attackDamageBonus`. |
| `attackSpeed`  | number   | `baseAttackSpeed + baseline`; spears use `1 / duration`.                                                                                       |

Class attributes are read from `MaceItem`/`TridentItem` `createAttributes()` chains.

### Armor: `item.armor`

| Field                      | Type     | Rule                                                              |
| -------------------------- | -------- | ----------------------------------------------------------------- |
| `durability`               | number   | `ArmorType.unitDurability × material.durabilityMultiplier`.       |
| `enchantable`              | boolean  | Material enchantment value > 0.                                   |
| `repairItems`              | string[] | Material repair item.                                             |
| `equippable`               | boolean  | Armor is equippable.                                              |
| `equipmentSlot`            | string   | Armor type slot (head/chest/legs/feet/body).                      |
| `armor`                    | boolean  | The item has armor stats.                                         |
| `armorDefense`             | number   | Material defense for the armor type.                              |
| `armorToughness`           | number   | Material toughness; `null` when the material has none.            |
| `armorKnockbackResistance` | number   | Material knockback resistance; `null` when the material has none. |

Humanoid armor uses `humanoidArmor(ArmorMaterials.X, ArmorType.Y)`. Wolf/horse/nautilus armor uses the `BODY` armor type; wolf armor also sets durability, repair item and a stack size of 1.

### Recipes and tags: `item.recipes`

| Field                   | Type           | Rule                                                                                                       |
| ----------------------- | -------------- | ---------------------------------------------------------------------------------------------------------- |
| `craftable`             | boolean        | A `crafting_shaped`, `crafting_shapeless`, `crafting_transmute` or `stonecutting` recipe outputs the item. |
| `brewingIngredient`     | boolean        | A `brewing` recipe uses the item as its reagent, or on 26.2 a `PotionBrewing.addVanillaMixes` mix does.    |
| `itemTags`              | string[]       | Inverted item tag map, without the default namespace.                                                      |
| `smeltable`             | boolean        | A `smelting` recipe uses the item as an ingredient.                                                        |
| `cookingTime`           | number (ticks) | `cookingtime`, fallback `200`.                                                                             |
| `cookingExperience`     | number         | `experience`, fallback `0`.                                                                                |
| `smokerSmeltable`       | boolean        | A `smoking` recipe uses the item.                                                                          |
| `blastFurnaceSmeltable` | boolean        | A `blasting` recipe uses the item.                                                                         |

Recipe types and result/ingredient shapes are read from `data/minecraft/recipe(s)/**.json`, with item tags resolved. Smoking/blasting-only items get a 100-tick, 0-XP entry.

### Sulfur cube archetype: `item.sulfur-cube-archetype`

| Field                 | Type   | Rule                                                                                                 |
| --------------------- | ------ | ---------------------------------------------------------------------------------------------------- |
| `sulfurCubeArchetype` | string | The first `SulfurCubeArchetypes` mapping whose item tag the item has, without the default namespace. |

### Creative tabs: `item.creative-tabs`

| Field          | Type     | Rule                                                                                                                                                                                                                                                                                                                         |
| -------------- | -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `creativeTabs` | string[] | Tab titles for `CreativeModeTabs.register(...)` display lambdas, including colored/weathering collections, copper families, generators (suspicious stew, ominous bottle, fireworks, paintings, enchanted books, banners) and explicit `accept`/`white`/`unaffected`/`waxed` calls. Search/hotbar/inventory tabs are skipped. |

### Survival: `item.survival`

| Field                | Type    | Rule                                                                                                                         |
| -------------------- | ------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `survivalObtainable` | boolean | `false` for the maintained unobtainable id list, any id containing `infested`, and any spawn egg. Everything else is `true`. |

The list holds `air`, the technical blocks and the blocks with no survival source, such as `player_head` (a head needs a player profile) and `petrified_oak_slab` (it never generates and cannot be crafted). Both can be placed if cheated in; the field is about obtaining, not placing. Suspicious sand and gravel stay obtainable: a falling block entity despawns and drops the block item. The list changes only when a snapshot adds or removes an unobtainable item.

## Compost and cooking fuel

There are two source eras:

- **Legacy** (before the number-provider data version): `ComposterBlock.bootStrap()` for compost chances and `FuelValues.vanillaBurnTimes(...)` for burn times. `FuelValues` can add items, item tags and blocks, and remove tags afterwards.
- **Modern**: `ContextIntProviders`/`NumberProviders` registrations embedded in item components (`.compostable(...)`, `.cooking(...)`).

`item.context-int` parses both and exposes four maps; `item.composter` and `item.cooking-fuel` prefer the legacy entry when present. `ClassRef` bounds select the era from `ctx.dataVersion`.

## Notes

- Item builder setters are matched by Java method name. Unknown methods are ignored, so a new builder method does not fail extraction unless it is required for an id or display name.
- Enum values are resolved through the constant resolver, not by lowercasing blindly. See [contributing.md](contributing.md#data-sources-and-constants).
- Equipment fields are shared between tool and armor modules; the later module in `itemModules` decides the final value.

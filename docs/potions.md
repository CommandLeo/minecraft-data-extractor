# Potions

`extractPotions` is a library function that reads `Potions` registrations. Use `extract(["potions"])` or the CLI `extract potions` to combine it with other targets.

```ts
import { extractPotions } from "minecraft-data-extractor";

const { data } = await extractPotions();
// data: PotionData[]
```

Each row is one registered potion, in `Potions` field order. The function takes the same `ExtractOptions` as the other extractors and returns `{ version, data, features, skipped }`.

## Fields

| Field             | Type               | Description                                                                             |
| ----------------- | ------------------ | --------------------------------------------------------------------------------------- |
| `id`              | string             | Potion registry id, such as `swiftness`, `strong_swiftness` or `water`.                 |
| `name`            | string             | Localized potion name from `item.minecraft.potion.effect.<suffix>`.                     |
| `splashName`      | string             | Localized splash potion name from `item.minecraft.splash_potion.effect.<suffix>`.       |
| `lingeringName`   | string             | Localized lingering potion name from `item.minecraft.lingering_potion.effect.<suffix>`. |
| `tippedArrowName` | string             | Localized tipped arrow name from `item.minecraft.tipped_arrow.effect.<suffix>`.         |
| `color`           | string             | Potion color as `#rrggbb`.                                                              |
| `effects`         | PotionEffectData[] | Effect instances applied by the potion, in constructor order.                           |

Each `effects` entry has:

| Field       | Type   | Description                        |
| ----------- | ------ | ---------------------------------- |
| `effect`    | string | Effect id, such as `speed`.        |
| `duration`  | number | Base duration in ticks.            |
| `amplifier` | number | Effect amplifier, starting at `0`. |

## Color

`color` follows `PotionContents.getColor`. Each effect adds its `MobEffect` color, multiplied by `amplifier + 1`. The totals are divided per channel with integer division. The four potions without effects are `water`, `mundane`, `thick`, and `awkward`. They use `PotionContents.BASE_POTION_COLOR`, which is `#385dc6` in 26.2 through 26.4.

## Tipped arrows

The game creates a tipped arrow variant for every registered potion. Build a list with names and colors:

```ts
const arrows = data.map(potion => ({
  id: potion.id,
  name: potion.tippedArrowName,
  color: potion.color,
}));
```

Base potions such as `awkward`, `mundane`, and `thick` have no effects. They share the generic `Tipped Arrow` name and the default potion color. Long and strong variants share a name suffix with their base potion, but each row keeps its own id, duration, and amplifier. Color is calculated from the effects in that row.

## Features

| Feature           | Implicit | Requires             | Writes                                                                             | Purpose                                                  |
| ----------------- | -------- | -------------------- | ---------------------------------------------------------------------------------- | -------------------------------------------------------- |
| `potion.registry` | yes      | `shared.mob-effects` | `id`, `name`, `splashName`, `lingeringName`, `tippedArrowName`, `color`, `effects` | Enumerates `Potions` registrations and their item names. |

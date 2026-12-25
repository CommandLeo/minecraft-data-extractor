# Effects

`extractEffects` is a library function that reads `MobEffects` registrations. Use `extract(["effects"])` or the CLI `extract effects` to combine it with other targets.

```ts
import { extractEffects } from "minecraft-data-extractor";

const { data } = await extractEffects();
// data: EffectData[]
```

Each row is one registered effect, in `MobEffects` field order. The function takes the same `ExtractOptions` as the other extractors and returns `{ version, data, features, skipped }`. The options are `version`, `cacheDir`, `outputPath`, `lang`, `namespacedIds`, `only`, `enable`, `disable`, `listFeatures`, and the logging options.

## Fields

| Field                | Type                    | Description                                                                   |
| -------------------- | ----------------------- | ----------------------------------------------------------------------------- |
| `id`                 | string                  | Effect registry id, such as `speed`.                                          |
| `name`               | string                  | Localized name from `effect.minecraft.<id>`.                                  |
| `color`              | string                  | Effect particle color as `#rrggbb`.                                           |
| `category`           | string                  | `beneficial`, `harmful` or `neutral` from `MobEffectCategory`.                |
| `instantaneous`      | boolean                 | True when the effect class extends `InstantaneousMobEffect`.                  |
| `blendIn`            | number \| null          | Blend-in duration in ticks from `setBlendDuration`. `null` when not set.      |
| `blendOut`           | number \| null          | Blend-out duration in ticks from `setBlendDuration`. `null` when not set.     |
| `blendOutAdvance`    | number \| null          | Blend-out advance in ticks from `setBlendDuration`. `null` when not set.      |
| `attributeModifiers` | AttributeModifierData[] | `addAttributeModifier` entries. Empty when the effect changes no attributes.  |
| `soundOnAdded`       | string \| null          | Sound event id from `withSoundOnAdded`. `null` when the effect adds no sound. |

Each `attributeModifiers` entry has:

| Field       | Type   | Description                                                   |
| ----------- | ------ | ------------------------------------------------------------- |
| `attribute` | string | Attribute id, such as `movement_speed`.                       |
| `modifier`  | string | Modifier id, such as `effect.speed`.                          |
| `amount`    | number | Base amount per effect level.                                 |
| `operation` | string | `add_value`, `add_multiplied_base` or `add_multiplied_total`. |

## Features

| Feature                      | Implicit | Requires                                | Writes                                                                                       | Purpose                                                    |
| ---------------------------- | -------- | --------------------------------------- | -------------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| `effect.registry`            | yes      | `shared.mob-effects`                    | `id`, `name`, `color`, `category`, `instantaneous`, `blendIn`, `blendOut`, `blendOutAdvance` | Enumerates `MobEffects` registrations and their metadata.  |
| `effect.attribute-modifiers` |          | `effect.registry`, `shared.mob-effects` | `attributeModifiers`                                                                         | Reads `addAttributeModifier` calls from each registration. |
| `effect.sound`               |          | `effect.registry`, `shared.mob-effects` | `soundOnAdded`                                                                               | Reads `withSoundOnAdded` calls from each registration.     |

# Minecraft Data Extractor

[![npm version](https://img.shields.io/npm/v/minecraft-data-extractor)](https://www.npmjs.com/package/minecraft-data-extractor)
[![npm downloads](https://img.shields.io/npm/dm/minecraft-data-extractor)](https://www.npmjs.com/package/minecraft-data-extractor)
[![Node.js](https://img.shields.io/node/v/minecraft-data-extractor)](https://www.npmjs.com/package/minecraft-data-extractor)
[![license](https://img.shields.io/npm/l/minecraft-data-extractor)](LICENSE)

Extracts block, item and entity data, and more, from any Minecraft version since 26.2.

<img src="assets/demo.gif" width="720" alt="CLI demo">

## Overview

The values come from the game's own code. The tool downloads the Mojang client JAR, decompiles only the classes it needs with [Vineflower](https://vineflower.org/), parses those sources with [tree-sitter](https://tree-sitter.github.io/tree-sitter/), and reads the wanted fields out of them. Each block, item, entity, effect or potion becomes one JSON row.

Downloads and decompiled sources are cached, so later runs for the same version reuse them. Values that vary by block state come out as nested condition maps:

```json
{
  "id": "oak_slab",
  "name": "Oak Slab",
  "destroyTime": 2,
  "explosionResistance": 3,
  "collisionTop": { "type=top": 16, "type=bottom": 8, "type=double": 16 },
  "fullCube": { "type=top": false, "type=bottom": false, "type=double": true },
  "suffocating": { "type=top": false, "type=bottom": false, "type=double": true }
}
```

Which fields appear depends on the features you enable, and each feature can be turned off.

## Install

```bash
npm install -g minecraft-data-extractor
```

Or run it without installing:

```bash
npx minecraft-data-extractor
```

## Usage

```bash
minecraft-data-extractor extract blocks items entities map-colors effects potions -o "all.json"
minecraft-data-extractor extract blocks -o "blocks.json"    # { blocks }
minecraft-data-extractor extract items -o "items.json"      # { items }
minecraft-data-extractor extract entities -o "entities.json" # { entities }
```

Relative output paths land in `out/`. `-v` picks the version and defaults to the latest release. Without `-o` the command parses everything and writes nothing. The first run downloads the client JAR and decompiles the selected classes; later runs reuse the cache. The [usage docs](docs/usage.md) cover the other options and feature selection with `--only`, `--enable` and `--disable`.

## Library

```ts
import { extract } from "minecraft-data-extractor";

const { data } = await extract(["blocks", "items", "entities", "mapColors", "effects", "potions"]);
// data: { blocks, items, entities, mapColors, effects, potions }

const {
  data: { blocks },
} = await extract(["blocks"], { only: "block.collision-shapes" });
```

Library calls write nothing unless you pass `outputPath`. Logging is off by default. Set `log: "text"` or `silent: false` for live progress on a terminal (piped runs get a one-line recap).

## Development

```bash
git clone https://github.com/CommandLeo/minecraft-data-extractor
cd minecraft-data-extractor
bun install
```

The dev scripts write `out/*.json`. The [contributing guide](docs/contributing.md) covers adding a property and diffing the output.

## Documentation

- [Usage and options](docs/usage.md)
- [Blocks](docs/blocks.md)
- [Items](docs/items.md)
- [Entities](docs/entities.md)
- [Effects](docs/effects.md)
- [Potions](docs/potions.md)
- [Condition maps](docs/conditions.md)
- [Features](docs/features.md)
- [Architecture and internals](docs/architecture.md)

## License

LGPL-3.0-or-later. See [LICENSE](LICENSE).

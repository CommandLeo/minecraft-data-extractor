import { describe, expect, test } from "bun:test";

import { lootTableDrops } from "#features/shared/block-loot-tables";

const silkTouch262 = {
  condition: "minecraft:match_tool",
  predicate: {
    predicates: {
      "minecraft:enchantments": [{ enchantments: "minecraft:silk_touch", levels: { min: 1 } }],
    },
  },
};

function item(name: string, extra: Record<string, unknown> = {}) {
  return { type: "minecraft:item", name, ...extra };
}

function drops(table: unknown): Record<string, boolean> {
  return Object.fromEntries(lootTableDrops(table));
}

describe("block loot tables", () => {
  test("glass requires silk touch in both condition eras", () => {
    expect(drops({ pools: [{ conditions: [silkTouch262], entries: [item("minecraft:glass")], rolls: 1 }] })).toEqual({
      "minecraft:glass": true,
    });
    expect(
      drops({
        pools: [{ condition: "minecraft:tool/can_silk_touch", entries: [item("minecraft:glass")], rolls: 1 }],
      }),
    ).toEqual({ "minecraft:glass": true });
  });

  test("stone's own item is silk gated, cobblestone is not", () => {
    const table = {
      pools: [
        {
          entries: [
            {
              type: "minecraft:alternatives",
              children: [
                item("minecraft:stone", { conditions: [silkTouch262] }),
                item("minecraft:cobblestone", { conditions: [{ condition: "minecraft:survives_explosion" }] }),
              ],
            },
          ],
          rolls: 1,
        },
      ],
    };
    expect(drops(table)).toEqual({ "minecraft:stone": true, "minecraft:cobblestone": false });
  });

  test("an item both gated and ungated is not silk-only", () => {
    expect(
      drops({
        pools: [
          {
            entries: [
              item("minecraft:leaves", { condition: "minecraft:tool/can_silk_touch" }),
              item("minecraft:leaves"),
            ],
            rolls: 1,
          },
        ],
      }),
    ).toEqual({ "minecraft:leaves": false });
  });

  test("entry-level and pool-level silk gates both count", () => {
    expect(
      drops({
        pools: [{ entries: [item("minecraft:ice", { condition: "minecraft:tool/can_silk_touch" })], rolls: 1 }],
      }),
    ).toEqual({ "minecraft:ice": true });
    expect(drops({ pools: [{ conditions: [silkTouch262], entries: [item("minecraft:ice")], rolls: 1 }] })).toEqual({
      "minecraft:ice": true,
    });
  });

  test("an inverted silk branch makes later alternatives silk-only", () => {
    expect(
      drops({
        pools: [
          {
            entries: [
              {
                type: "minecraft:alternatives",
                children: [
                  {
                    type: "minecraft:alternatives",
                    condition: { type: "minecraft:inverted", term: "minecraft:tool/can_silk_touch" },
                    children: [item("minecraft:snowball")],
                  },
                  {
                    type: "minecraft:alternatives",
                    children: [item("minecraft:snow")],
                  },
                ],
              },
            ],
            rolls: 1,
          },
        ],
      }),
    ).toEqual({ "minecraft:snowball": false, "minecraft:snow": true });
  });

  test("any_of with shears does not require silk touch, all_of does", () => {
    expect(
      drops({
        pools: [
          {
            entries: [
              item("minecraft:oak_leaves", {
                condition: {
                  type: "minecraft:any_of",
                  terms: ["minecraft:tool/can_shear", "minecraft:tool/can_silk_touch"],
                },
              }),
            ],
            rolls: 1,
          },
        ],
      }),
    ).toEqual({ "minecraft:oak_leaves": false });
    expect(
      drops({
        pools: [
          {
            entries: [
              item("minecraft:ice", {
                condition: {
                  type: "minecraft:all_of",
                  terms: ["minecraft:tool/can_silk_touch", { type: "minecraft:survives_explosion" }],
                },
              }),
            ],
            rolls: 1,
          },
        ],
      }),
    ).toEqual({ "minecraft:ice": true });
  });

  test("tables without items produce an empty map", () => {
    expect(drops({ pools: [] })).toEqual({});
    expect(drops({ pools: [{ entries: [{ type: "minecraft:empty" }], rolls: 1 }] })).toEqual({});
    expect(
      drops({
        pools: [{ entries: [{ type: "minecraft:tag", name: "minecraft:example" }], rolls: 1 }],
      }),
    ).toEqual({});
  });
});

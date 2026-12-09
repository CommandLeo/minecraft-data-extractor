import { describe, expect, test } from "bun:test";

import { colorVariants, weatheringVariants } from "#core/variants";

const PREFIXES = [
  { prefix: "", state: "UNAFFECTED" },
  { prefix: "exposed_", state: "EXPOSED" },
  { prefix: "waxed_", state: "UNAFFECTED" },
];

describe("variant expansion", () => {
  test("strips a dyed_ prefix before adding colors", () => {
    expect(colorVariants("dyed_terracotta", ["white", "black"])).toEqual([
      { id: "white_terracotta", color: "white" },
      { id: "black_terracotta", color: "black" },
    ]);
  });

  test("expands weathering variants", () => {
    expect(weatheringVariants("copper_bars", PREFIXES)).toEqual([
      { id: "copper_bars", prefix: "", state: "UNAFFECTED" },
      { id: "exposed_copper_bars", prefix: "exposed_", state: "EXPOSED" },
      { id: "waxed_copper_bars", prefix: "waxed_", state: "UNAFFECTED" },
    ]);
  });

  test("uses source-declared special names", () => {
    const specialNames = new Map([
      [
        "copper_block",
        new Map([
          ["UNAFFECTED", "copper_block"],
          ["EXPOSED", "copper"],
        ]),
      ],
    ]);
    expect(weatheringVariants("copper_block", PREFIXES, specialNames)).toEqual([
      { id: "copper_block", prefix: "", state: "UNAFFECTED" },
      { id: "exposed_copper", prefix: "exposed_", state: "EXPOSED" },
      { id: "waxed_copper_block", prefix: "waxed_", state: "UNAFFECTED" },
    ]);
  });
});

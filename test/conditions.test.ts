import { describe, expect, test } from "bun:test";

import { buildConditionalMap, collapseEquivalentValues } from "#features/blocks/shapes/conditions";
import { canonicalStateValue } from "#features/blocks/shapes/directions";

describe("conditional maps", () => {
  test("drops properties that never change the value", () => {
    const result = buildConditionalMap([
      {
        values: new Map([
          ["type", "bottom"],
          ["facing", "north"],
        ]),
        value: 8,
      },
      {
        values: new Map([
          ["type", "top"],
          ["facing", "north"],
        ]),
        value: 16,
      },
      {
        values: new Map([
          ["type", "bottom"],
          ["facing", "south"],
        ]),
        value: 8,
      },
      {
        values: new Map([
          ["type", "top"],
          ["facing", "south"],
        ]),
        value: 16,
      },
    ]);

    expect(result).toEqual({ "type=bottom": 8, "type=top": 16 });
  });

  test("factors out a property whose branch resolves everywhere", () => {
    const entries = [];
    for (const half of ["upper", "lower"]) {
      for (const age of ["0", "1"]) {
        entries.push({
          values: new Map([
            ["age", age],
            ["half", half],
          ]),
          value: half === "upper" ? null : Number(age),
        });
      }
    }

    expect(buildConditionalMap(entries)).toEqual({
      "half=upper": null,
      "half=lower": { "age=0": 0, "age=1": 1 },
    });
  });

  test("merges states that share conditions", () => {
    const result = buildConditionalMap(
      [
        { values: new Map([["light", "0"]]), value: 1 },
        { values: new Map([["light", "0"]]), value: 2 },
      ],
      { merge: values => values.reduce((sum, value) => sum + value, 0) },
    );

    expect(result).toBe(3);
  });

  test("collapses equivalent condition values", () => {
    expect(
      collapseEquivalentValues({ "axis=y": "wood", "axis=x": "stone", "axis=z": "stone" }, canonicalStateValue),
    ).toEqual({ "axis=vertical": "wood", "axis=horizontal": "stone" });

    expect(collapseEquivalentValues({ "facing=north": 1 }, canonicalStateValue)).toEqual({
      "facing=sideways": 1,
    });
  });

  test("orders waterlogged true before false and facing up, down, sideways", () => {
    const waterlogged = buildConditionalMap([
      { values: new Map([["waterlogged", "false"]]), value: false },
      { values: new Map([["waterlogged", "true"]]), value: true },
    ]);
    expect(Object.keys(waterlogged)).toEqual(["waterlogged=true", "waterlogged=false"]);

    const facing = collapseEquivalentValues(
      buildConditionalMap([
        { values: new Map([["facing", "north"]]), value: 1 },
        { values: new Map([["facing", "down"]]), value: 2 },
        { values: new Map([["facing", "up"]]), value: 3 },
      ]),
      canonicalStateValue,
    );
    expect(Object.keys(facing)).toEqual(["facing=up", "facing=down", "facing=sideways"]);
  });

  test("drops the map when every state collapses to the same value", () => {
    expect(
      collapseEquivalentValues({ "axis=y": "wood", "axis=x": "wood", "axis=z": "wood" }, canonicalStateValue),
    ).toBe("wood");
  });
});

import { describe, expect, test } from "bun:test";

import { rangeSet } from "#core/number-set";

describe("rangeSet", () => {
  test("keeps a single exact value as a scalar", () => {
    expect(rangeSet(20)).toBe(20);
    expect(rangeSet(0)).toBe(0);
  });

  test("wraps one interval", () => {
    expect(rangeSet([15, 30])).toEqual([[15, 30]]);
  });

  test("keeps a mixed union of values and intervals", () => {
    expect(rangeSet(20, [40, 100], 150)).toEqual([20, [40, 100], 150]);
  });

  test("sorts members", () => {
    expect(rangeSet(150, [40, 100], 20)).toEqual([20, [40, 100], 150]);
  });

  test("merges overlapping, contained and touching members", () => {
    expect(rangeSet([0, 10], [5, 15])).toEqual([[0, 15]]);
    expect(rangeSet([0, 10], [2, 8])).toEqual([[0, 10]]);
    expect(rangeSet([0, 10], [10, 20])).toEqual([[0, 20]]);
  });

  test("deduplicates members", () => {
    expect(rangeSet([5, 10], [5, 10])).toEqual([[5, 10]]);
    expect(rangeSet(7, 7)).toBe(7);
  });

  test("collapses a degenerate interval to a scalar", () => {
    expect(rangeSet([20, 20])).toBe(20);
    expect(rangeSet([20, 20], [40, 40])).toEqual([20, 40]);
  });

  test("rejects invalid members", () => {
    expect(() => rangeSet([30, 15])).toThrow("must not exceed maximum");
    expect(() => rangeSet(Number.NaN)).toThrow("finite numbers");
    expect(() => rangeSet(Number.POSITIVE_INFINITY)).toThrow("finite numbers");
  });
});

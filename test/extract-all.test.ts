import { describe, expect, test } from "bun:test";

import { extractAll } from "../src/extract-all.ts";

describe("extractAll", () => {
  test("returns an empty map color palette when listing features", async () => {
    const result = await extractAll({ listFeatures: true });
    expect(result.data).toEqual({ blocks: [], items: [], entities: [], mapColors: {} });
  });
});

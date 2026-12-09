import { describe, expect, test } from "bun:test";

import { invertTags, loadRawTags, resolveTag } from "#core/tags";
import type { Jar } from "#core/zip";

describe("tag resolution", () => {
  const raw = new Map<string, string[]>([
    ["minecraft:planks", ["oak_planks", "#minecraft:wooden"]],
    ["minecraft:wooden", ["oak_planks", "birch_planks"]],
    ["minecraft:logs", ["#minecraft:wooden"]],
  ]);

  test("expands nested tags without duplicates", () => {
    expect(resolveTag(raw, "minecraft:planks").toSorted()).toEqual(["minecraft:birch_planks", "minecraft:oak_planks"]);
  });

  test("does not loop on cycles", () => {
    const cyclic = new Map<string, string[]>([
      ["minecraft:a", ["#minecraft:b"]],
      ["minecraft:b", ["#minecraft:a"]],
    ]);
    expect(resolveTag(cyclic, "minecraft:a")).toEqual([]);
  });

  test("inverts tags to entries", () => {
    const index = invertTags(raw);
    expect(index.get("minecraft:oak_planks")).toContain("minecraft:planks");
    expect(index.get("minecraft:oak_planks")).toContain("minecraft:wooden");
    expect(index.get("minecraft:birch_planks")).toContain("minecraft:logs");
  });
});

describe("loadRawTags", () => {
  test("reads each directory set once per jar", () => {
    let reads = 0;
    const jar: Jar = {
      getEntry: () => null,
      getEntries: () => [
        {
          entryName: "data/minecraft/tags/item/planks.json",
          getData: () => {
            reads += 1;
            return Buffer.from(JSON.stringify({ values: ["minecraft:oak_planks"] }));
          },
        },
      ],
    };

    expect(loadRawTags(jar, ["data/minecraft/tags/item/"]).get("minecraft:planks")).toEqual(["minecraft:oak_planks"]);
    expect(loadRawTags(jar, ["data/minecraft/tags/item/"])).toBe(loadRawTags(jar, ["data/minecraft/tags/item/"]));
    expect(reads).toBe(1);
  });
});

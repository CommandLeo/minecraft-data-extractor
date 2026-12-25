import { describe, expect, test } from "bun:test";

import { parseExtractTargets } from "#core/cli";
import { extractBlocks } from "#features/blocks/run";

import { extract } from "../src/extract.ts";

describe("extract", () => {
  test("lists features for only the requested targets", async () => {
    const blocks = await extract(["blocks"], { listFeatures: true });
    expect(Object.keys(blocks.data)).toEqual(["blocks"]);
    expect(blocks.data.blocks).toEqual([]);
    expect(blocks.features).toContain("block.registry");
    expect(blocks.features).not.toContain("shared.map-colors");

    const status = await extract(["effects", "potions"], { listFeatures: true });
    expect(Object.keys(status.data)).toEqual(["effects", "potions"]);
    expect(status.data.effects).toEqual([]);
    expect(status.data.potions).toEqual([]);
    expect(status.features.filter(id => id === "shared.mob-effects")).toHaveLength(1);
  });

  test("requires at least one target and rejects unknown targets", async () => {
    await expect(extract([])).rejects.toThrow("At least one extract target is required");
    await expect(extract(["nope" as never])).rejects.toThrow("Unknown extract target 'nope'");
  });

  test("keeps map colors out of the blocks target", async () => {
    const result = await extract(["blocks", "mapColors"], { listFeatures: true });
    expect(Object.keys(result.data)).toEqual(["blocks", "mapColors"]);
    expect(result.data.mapColors).toEqual({});
    expect(result.features).toContain("shared.map-colors");
  });

  test("legacy blocks wrapper keeps its listFeatures shape", async () => {
    const blocks = await extractBlocks({ listFeatures: true });
    expect(blocks.data).toEqual([]);
  });
});

describe("CLI target parsing", () => {
  test("maps target names to library targets", () => {
    expect(parseExtractTargets(["blocks", "map-colors", "effects"])).toEqual(["blocks", "mapColors", "effects"]);
  });

  test("rejects unknown targets", () => {
    expect(() => parseExtractTargets(["blocks", "all"])).toThrow("Unknown extract target 'all'");
  });
});

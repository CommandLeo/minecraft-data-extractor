import { describe, expect, test } from "bun:test";

import AdmZip from "adm-zip";

import type { ModuleContext } from "#core/pipeline/module";
import { worldgenModule } from "#features/shared/worldgen";
import type { WorldgenData } from "#features/shared/worldgen";

function read(files: Record<string, unknown>): WorldgenData {
  const zip = new AdmZip();
  for (const [name, data] of Object.entries(files)) {
    zip.addFile(name, Buffer.from(typeof data === "string" ? data : JSON.stringify(data)));
  }
  return worldgenModule.create({ zip } as unknown as ModuleContext).data as WorldgenData;
}

describe("shared.worldgen", () => {
  test("collects block ids from terrain, rules and features", () => {
    const data = read({
      "data/minecraft/worldgen/noise_settings/overworld.json": {
        default_block: "minecraft:stone",
        default_fluid: "minecraft:water",
        material_rule: "minecraft:overworld",
      },
      "data/minecraft/worldgen/material_rule/soil.json": {
        type: "minecraft:block",
        result_state: "minecraft:dirt",
      },
      "data/minecraft/worldgen/feature/ore_granite.json": {
        type: "minecraft:ore",
        targets: [{ state: "minecraft:granite", target: { tag: "minecraft:base_stone_overworld" } }],
      },
      "data/minecraft/worldgen/feature/end_gateway.json": {
        type: "minecraft:end_gateway",
        result_state: "minecraft:stone",
      },
      "data/minecraft/worldgen/feature/oak.json": {
        type: "minecraft:tree",
        trunk_provider: { type: "minecraft:simple_state_provider", state: { id: "minecraft:oak_log" } },
      },
      "data/minecraft/worldgen/feature/amethyst_geode.json": {
        type: "minecraft:geode",
        blocks: { filling_provider: { id: "minecraft:amethyst_block" } },
      },
      "data/minecraft/worldgen/feature/warped_fungus.json": {
        type: "minecraft:huge_fungus",
        replaceable_blocks: {
          type: "minecraft:matching_blocks",
          blocks: ["minecraft:torchflower", "minecraft:wither_rose"],
        },
      },
      "data/minecraft/tags/block/corals.json": { values: ["#minecraft:coral_plants", "minecraft:tube_coral_fan"] },
      "data/minecraft/tags/block/coral_plants.json": { values: ["minecraft:tube_coral", "minecraft:brain_coral"] },
      "data/minecraft/worldgen/feature/coral/block_decoration.json": {
        type: "minecraft:overlay",
        features: [
          {
            feature: {
              type: "minecraft:simple_block",
              to_place: { type: "minecraft:random_block", blocks: "#minecraft:corals" },
            },
          },
          {
            feature: {
              type: "minecraft:simple_block",
              to_place: { type: "minecraft:random_block", blocks: "minecraft:fire_coral_wall_fan" },
            },
          },
          {
            feature: {
              type: "minecraft:simple_block",
              to_place: { type: "minecraft:random_block", blocks: ["minecraft:horn_coral", "minecraft:bubble_coral"] },
            },
          },
        ],
      },
      "data/minecraft/worldgen/placed_feature/skip.json": { feature: "minecraft:diamond_block", placement: [] },
    });

    for (const id of [
      "minecraft:stone",
      "minecraft:water",
      "minecraft:dirt",
      "minecraft:granite",
      "minecraft:oak_log",
      "minecraft:amethyst_block",
      "minecraft:tube_coral",
      "minecraft:brain_coral",
      "minecraft:tube_coral_fan",
      "minecraft:fire_coral_wall_fan",
      "minecraft:horn_coral",
      "minecraft:bubble_coral",
    ]) {
      expect(data.blocks.has(id)).toBe(true);
    }
    expect(data.blocks.has("minecraft:base_stone_overworld")).toBe(false);
    expect(data.blocks.has("minecraft:end_gateway")).toBe(false);
    expect(data.blocks.has("minecraft:torchflower")).toBe(false);
    expect(data.blocks.has("minecraft:wither_rose")).toBe(false);
    expect(data.blocks.has("minecraft:diamond_block")).toBe(false);
  });

  test("skips datapack files and malformed entries", () => {
    const data = read({
      "data/minecraft/datapacks/pack/data/minecraft/worldgen/feature/skip.json": {
        type: "minecraft:block",
        result_state: "minecraft:diamond_block",
      },
      "data/minecraft/worldgen/feature/broken.json": "{",
    });

    expect(data.blocks.size).toBe(0);
  });
});

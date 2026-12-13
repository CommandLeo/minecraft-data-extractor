import { describe, expect, test } from "bun:test";

import type { ModuleContext } from "#core/pipeline/module";
import { survivalModule } from "#features/items/modules/survival";
import { isSurvivalObtainable } from "#features/items/survival-data";
import type { ItemEvalState, ItemModuleImpl } from "#features/items/types";
import type { ItemData } from "#types/item";

describe("survival obtainable", () => {
  test("marks the maintained unobtainable list, spawn eggs and infested blocks", () => {
    for (const id of [
      "minecraft:air",
      "minecraft:bedrock",
      "minecraft:player_head",
      "minecraft:petrified_oak_slab",
      "minecraft:command_block",
      "minecraft:zombie_spawn_egg",
      "minecraft:infested_stone",
    ]) {
      expect(isSurvivalObtainable(id)).toBe(false);
    }
  });

  test("leaves everything else obtainable", () => {
    for (const id of [
      "stone",
      "minecraft:oak_log",
      "minecraft:diamond",
      "minecraft:elytra",
      "minecraft:suspicious_sand",
      "minecraft:suspicious_gravel",
    ]) {
      expect(isSurvivalObtainable(id)).toBe(true);
    }
  });
});

describe("item.survival", () => {
  test("writes the field for every item", () => {
    const impl = survivalModule.create({} as ModuleContext) as ItemModuleImpl;
    const row: ItemData = { id: "bedrock", name: "Bedrock" };
    impl.apply?.(row, {} as ModuleContext, { candidate: { id: "bedrock" } } as ItemEvalState);

    expect(row.survivalObtainable).toBe(false);
  });
});

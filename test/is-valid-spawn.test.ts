import { describe, expect, test } from "bun:test";

import { getMethodArguments, parseJavaSource } from "#core/java";
import { lightEmissionAt } from "#features/blocks/modules/is-valid-spawn";
import { parseSpawnRule } from "#features/blocks/parsers/spawn";
import { block, box, hasFullFace } from "#features/blocks/shapes/shape";

const BLOCKS = `
class Blocks {
  private static boolean never(BlockState state, BlockGetter level, BlockPos pos, EntityType<?> type) {
    return false;
  }

  private static boolean always(BlockState state, BlockGetter level, BlockPos pos, EntityType<?> type) {
    return true;
  }

  private static boolean ocelotOrParrot(BlockState state, BlockGetter level, BlockPos pos, EntityType<?> type) {
    return type == EntityTypes.OCELOT || type == EntityTypes.PARROT;
  }
}
`;

const USAGE = `
class Usage {
  static final Object A = Properties.of().isValidSpawn(Blocks::never);
  static final Object B = Properties.of().isValidSpawn(Blocks::always);
  static final Object C = Properties.of().isValidSpawn(Blocks::ocelotOrParrot);
  static final Object D = Properties.of().isValidSpawn((state, level, pos, type) -> type == EntityTypes.POLAR_BEAR);
  static final Object E = Properties.of().isValidSpawn((state, level, pos, type) -> type.fireImmune());
  static final Object F = Properties.of().isValidSpawn((state, level, pos, type) -> state.isFaceSturdy(level, pos, Direction.UP) && state.getLightEmission() < 14);
}
`;

const ENTITY_IDS = new Map([
  ["OCELOT", "ocelot"],
  ["PARROT", "parrot"],
  ["POLAR_BEAR", "polar_bear"],
]);

describe("isValidSpawn predicate", () => {
  const blocksTree = parseJavaSource(BLOCKS);
  const values = new Map(
    parseJavaSource(USAGE)
      .rootNode.descendantsOfType("method_invocation")
      .filter(call => call.childForFieldName("name")?.text === "isValidSpawn")
      .map((call, index) => [String.fromCharCode("A".charCodeAt(0) + index), getMethodArguments(call)[0]]),
  );

  test("reads never, always and entity-restricted methods", () => {
    expect(parseSpawnRule(values.get("A"), blocksTree, ENTITY_IDS)).toEqual({ kind: "never" });
    expect(parseSpawnRule(values.get("B"), blocksTree, ENTITY_IDS)).toEqual({ kind: "always" });
    expect(parseSpawnRule(values.get("C"), blocksTree, ENTITY_IDS)).toEqual({
      kind: "entities",
      ids: ["minecraft:ocelot", "minecraft:parrot"],
    });
  });

  test("reads entity lambdas and the fire-immune rule", () => {
    expect(parseSpawnRule(values.get("D"), blocksTree, ENTITY_IDS)).toEqual({
      kind: "entities",
      ids: ["minecraft:polar_bear"],
    });
    expect(parseSpawnRule(values.get("E"), blocksTree, ENTITY_IDS)).toEqual({ kind: "fireImmune" });
  });

  test("leaves the default support-face predicate unresolved", () => {
    expect(parseSpawnRule(values.get("F"), blocksTree, ENTITY_IDS)).toBeNull();
  });
});

describe("spawn support", () => {
  test("requires a full upward support face", () => {
    expect(hasFullFace(block(), "up")).toBe(true);
    expect(hasFullFace(box(0, 0, 0, 16, 8, 16), "up")).toBe(false);
    expect(hasFullFace(box(0, 0, 0, 8, 16, 16), "up")).toBe(false);
  });

  test("resolves conditional light emission by state", () => {
    const light = { "lit=true": 15, "lit=false": 0 };
    expect(lightEmissionAt(light, { values: new Map([["lit", "true"]]) })).toBe(15);
    expect(lightEmissionAt(light, { values: new Map([["lit", "false"]]) })).toBe(0);
    expect(lightEmissionAt(0, { values: new Map() })).toBe(0);
  });
});

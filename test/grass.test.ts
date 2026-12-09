import { describe, expect, test } from "bun:test";

import { isSnowExempt } from "#features/blocks/modules/grass";
import type { BlockIdConstants } from "#features/blocks/parsers/block-id-constants";
import { lightKills, parseStayAliveRule, type StayAliveRule } from "#features/blocks/parsers/grass";
import type { StateSchema } from "#features/blocks/shapes/state";

const BLOCK_IDS: BlockIdConstants = {
  itemIds: new Map([["SNOW", "snow"]]),
  ids: new Map(),
};

const SPREADING_SNOWY_BLOCK = `
class SpreadingSnowyBlock {
  private static boolean canStayAlive(final BlockState state, final LevelReader level, final BlockPos pos) {
    BlockPos above = pos.above();
    BlockState aboveState = level.getBlockState(above);
    if (aboveState.is(Blocks.SNOW) && (Integer)aboveState.getValue(SnowLayerBlock.LAYERS) == 1) {
      return true;
    }

    if (aboveState.getFluidState().isFull()) {
      return false;
    }

    int lightDampeningTopFace = LightEngine.getLightDampeningInto(
      state, aboveState, Direction.UP, aboveState.getLightDampening()
    );
    return lightDampeningTopFace < 15;
  }
}
`;

describe("SpreadingSnowyBlock rule", () => {
  test("reads the snow exemption, fluid clause and light threshold", () => {
    expect(parseStayAliveRule(SPREADING_SNOWY_BLOCK, BLOCK_IDS)).toEqual({
      snowExemption: { blockId: "snow", propertyField: "LAYERS", value: "1" },
      fluidKills: true,
      lightDirection: "up",
      lightOperator: "<",
      lightThreshold: 15,
    });
  });

  test("turns a stay-alive comparison into a kill comparison", () => {
    const rule = parseStayAliveRule(SPREADING_SNOWY_BLOCK, BLOCK_IDS)!;
    expect(lightKills(rule, 14)).toBe(false);
    expect(lightKills(rule, 15)).toBe(true);
    expect(lightKills(rule, 16)).toBe(true);
    expect(lightKills({ lightOperator: "<=", lightThreshold: 15 }, 15)).toBe(false);
    expect(lightKills({ lightOperator: "<=", lightThreshold: 15 }, 16)).toBe(true);
  });

  test("applies the parsed snow exemption by block id and property value", () => {
    const rule: StayAliveRule = parseStayAliveRule(SPREADING_SNOWY_BLOCK, BLOCK_IDS)!;
    const property = { name: "layers", kind: "integer" as const, values: ["1", "2"] };
    const schema: StateSchema = {
      properties: [property],
      byField: new Map([["LAYERS", property]]),
      defaults: new Map([["layers", "1"]]),
      ignored: new Set(),
    };
    expect(isSnowExempt(rule, "snow", schema, { values: new Map([["layers", "1"]]) })).toBe(true);
    expect(isSnowExempt(rule, "snow", schema, { values: new Map([["layers", "2"]]) })).toBe(false);
    expect(isSnowExempt(rule, "stone", schema, { values: new Map([["layers", "1"]]) })).toBe(false);
    expect(isSnowExempt({ ...rule, snowExemption: null }, "snow", schema, { values: new Map([["layers", "1"]]) })).toBe(
      false,
    );
  });

  test("returns null when the method cannot be read", () => {
    expect(parseStayAliveRule(undefined, BLOCK_IDS)).toBeNull();
    expect(parseStayAliveRule("class X { void f() {} }", BLOCK_IDS)).toBeNull();
    expect(
      parseStayAliveRule(SPREADING_SNOWY_BLOCK.replace("LightEngine.getLightDampeningInto", "foo"), BLOCK_IDS),
    ).toBeNull();
  });
});

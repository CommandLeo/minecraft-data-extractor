import { describe, expect, test } from "bun:test";

import type Parser from "tree-sitter";

import { parseJavaSource } from "#core/java";
import { evaluateLight, type LightContext } from "#features/blocks/modules/light";
import { createConstantResolver } from "#features/blocks/parsers/constants";
import type { StateProperty, StateSchema } from "#features/blocks/shapes/state";

const CANDLE_BLOCK = `
class CandleBlock {
  static final ToIntFunction<BlockState> LIGHT_EMISSION =
    state -> state.getValue(LIT) ? 3 * (Integer)state.getValue(CANDLES) : 0;
}
`;

const SEA_PICKLE_BLOCK = `
class SeaPickleBlock {
  public static boolean isDead(final BlockState state) {
    return !(Boolean)state.getValue(WATERLOGGED);
  }
}
`;

const RESPAWN_ANCHOR_BLOCK = `
class RespawnAnchorBlock {
  public static int getScaledChargeLevel(final BlockState state, final int maximum) {
    return Mth.floor(((Integer)state.getValue(CHARGE) - 0) / 4.0F * maximum);
  }
}
`;

const LIGHT_BLOCK = `
class LightBlock {
  public static final ToIntFunction<BlockState> LIGHT_EMISSION = state -> (Integer)state.getValue(LEVEL);
}
`;

const BLOCKS = `
class Blocks {
  static final Block CANDLE = register(id, CandleBlock::new, Properties.of().lightLevel(CandleBlock.LIGHT_EMISSION));
  static final Block LAMP = register(id, Block::new, Properties.of().lightLevel(litBlockEmission(15)));
  static final Block PICKLE = register(
    id,
    SeaPickleBlock::new,
    Properties.of().lightLevel(state -> SeaPickleBlock.isDead(state) ? 0 : 3 + 3 * (Integer)state.getValue(SeaPickleBlock.PICKLES))
  );
  static final Block ANCHOR = register(
    id,
    RespawnAnchorBlock::new,
    Properties.of().lightLevel(state -> RespawnAnchorBlock.getScaledChargeLevel(state, 15))
  );
  static final Block LIGHT = register(id, LightBlock::new, Properties.of().lightLevel(LightBlock.LIGHT_EMISSION));

  private static ToIntFunction<BlockState> litBlockEmission(final int lightEmission) {
    return state -> state.getValue(BlockStateProperties.LIT) ? lightEmission : 0;
  }
}
`;

const SOURCES: Record<string, string> = {
  "net/minecraft/world/level/block/CandleBlock": CANDLE_BLOCK,
  "net/minecraft/world/level/block/SeaPickleBlock": SEA_PICKLE_BLOCK,
  "net/minecraft/world/level/block/RespawnAnchorBlock": RESPAWN_ANCHOR_BLOCK,
  "net/minecraft/world/level/block/LightBlock": LIGHT_BLOCK,
};

function property(name: string, kind: "boolean" | "integer", values: string[]): StateProperty {
  return { name, kind, values };
}

function schema(): StateSchema {
  const lit = property("lit", "boolean", ["false", "true"]);
  const candles = property("candles", "integer", ["1", "2", "3", "4"]);
  const waterlogged = property("waterlogged", "boolean", ["false", "true"]);
  const pickles = property("pickles", "integer", ["1", "2", "3", "4"]);
  const charges = property("charges", "integer", ["0", "1", "2", "3", "4"]);
  const level = property(
    "level",
    "integer",
    Array.from({ length: 16 }, (_, index) => String(index)),
  );
  return {
    properties: [lit, candles, waterlogged, pickles, charges, level],
    byField: new Map([
      ["LIT", lit],
      ["CANDLES", candles],
      ["WATERLOGGED", waterlogged],
      ["PICKLES", pickles],
      ["CHARGE", charges],
      ["LEVEL", level],
    ]),
    defaults: new Map(),
    ignored: new Set(),
  };
}

function lightArgs(): Map<string, Parser.SyntaxNode> {
  const tree = parseJavaSource(BLOCKS);
  const args = new Map<string, Parser.SyntaxNode>();
  for (const field of tree.rootNode.descendantsOfType("field_declaration")) {
    const name = field.namedChildren
      .find(child => child.type === "variable_declarator")
      ?.childForFieldName("name")?.text;
    const invocation = field
      .descendantsOfType("method_invocation")
      .find(i => i.childForFieldName("name")?.text === "lightLevel");
    const arg = invocation?.childForFieldName("arguments")?.namedChildren[0];
    if (name && arg) args.set(name, arg);
  }
  return args;
}

describe("light emission", () => {
  const context: LightContext = {
    blocksTree: parseJavaSource(BLOCKS),
    constants: createConstantResolver({ CandleBlock: CANDLE_BLOCK, LightBlock: LIGHT_BLOCK }),
    sources: {
      source: internalName => SOURCES[internalName],
      internalName: simpleName => `net/minecraft/world/level/block/${simpleName}`,
      header: () => null,
    },
    schema: schema(),
  };
  const args = lightArgs();

  test("evaluates a field lambda per candle count", () => {
    expect(evaluateLight(args.get("CANDLE"), context)).toEqual({
      "lit=false": 0,
      "lit=true": { "candles=1": 3, "candles=2": 6, "candles=3": 9, "candles=4": 12 },
    });
  });

  test("resolves a helper method and binds its argument", () => {
    expect(evaluateLight(args.get("LAMP"), context)).toEqual({ "lit=false": 0, "lit=true": 15 });
  });

  test("resolves a static predicate and an integer property", () => {
    expect(evaluateLight(args.get("PICKLE"), context)).toEqual({
      "waterlogged=false": 0,
      "waterlogged=true": { "pickles=1": 6, "pickles=2": 9, "pickles=3": 12, "pickles=4": 15 },
    });
  });

  test("resolves a static method with arithmetic and Mth.floor", () => {
    expect(evaluateLight(args.get("ANCHOR"), context)).toEqual({
      "charges=0": 0,
      "charges=1": 3,
      "charges=2": 7,
      "charges=3": 11,
      "charges=4": 15,
    });
  });

  test("resolves a static field lambda", () => {
    expect(evaluateLight(args.get("LIGHT"), context)).toEqual(
      Object.fromEntries(Array.from({ length: 16 }, (_, level) => [`level=${level}`, level])),
    );
  });
});

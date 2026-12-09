import { describe, expect, test } from "bun:test";

import type { BlockIdConstants } from "#features/blocks/parsers/block-id-constants";
import {
  conditionValueAt,
  parseDoorOpenByHand,
  parseFluidKind,
  parseFluidProperty,
  parsePathTypeTags,
  taggedPathType,
} from "#features/blocks/parsers/pathfinding";
import {
  compilePathMethod,
  defaultPathfindable,
  type CompileOptions,
  type PathEvalContext,
} from "#features/blocks/parsers/pathfinding-source";
import type { StateSchema } from "#features/blocks/shapes/state";

const EMPTY_SCHEMA: StateSchema = {
  properties: [],
  byField: new Map(),
  defaults: new Map(),
  ignored: new Set(),
};

const EMPTY_IDS: BlockIdConstants = { itemIds: new Map(), ids: new Map() };

function options(overrides: Partial<CompileOptions> = {}): CompileOptions {
  return { blockIds: EMPTY_IDS, tagIds: new Map(), ...overrides };
}

function context(overrides: Partial<PathEvalContext> = {}): PathEvalContext {
  return {
    kind: "land",
    state: new Map(),
    schema: EMPTY_SCHEMA,
    fullCube: false,
    fluidKind: "none",
    hasCollision: false,
    blockId: "stone",
    tags: new Set(),
    extendsClass: () => false,
    doorOpenByHand: true,
    pathfindableLand: false,
    ...overrides,
  };
}

const DOOR = `class DoorBlock {
  protected boolean isPathfindable(BlockState state, PathComputationType type) {
    return switch (type) {
      case LAND, AIR -> state.getValue(OPEN);
      case WATER -> false;
      default -> throw new MatchException(null, null);
    };
  }
}`;

const SNOW = `class SnowLayerBlock {
  protected boolean isPathfindable(BlockState state, PathComputationType type) {
    return type == PathComputationType.LAND ? (Integer)state.getValue(LAYERS) < 5 : false;
  }
}`;

const LIQUID = `class LiquidBlock {
  protected boolean isPathfindable(BlockState state, PathComputationType type) {
    return !this.fluid.is(FluidTags.LAVA);
  }
}`;

const VEGETATION = `class VegetationBlock {
  protected boolean isPathfindable(BlockState state, PathComputationType type) {
    return type == PathComputationType.AIR && !this.hasCollision ? true : super.isPathfindable(state, type);
  }
}`;

const PATH_TYPE = `class WalkNodeEvaluator {
  protected static PathType getPathTypeFromState(BlockGetter level, BlockPos pos) {
    BlockState blockState = level.getBlockState(pos);
    Block block = blockState.getBlock();
    if (blockState.isAir()) return PathType.OPEN;
    if (blockState.is(BlockTags.TRAPDOORS) || blockState.is(Blocks.LILY_PAD)) return PathType.TRAPDOOR;
    if (blockState.is(Blocks.POWDER_SNOW)) return PathType.POWDER_SNOW;
    if (blockState.is(Blocks.CACTUS)) return PathType.DAMAGING;
    if (blockState.is(BlockTags.SPELEOTHEMS)) return PathType.DAMAGE_CAUTIOUS;
    FluidState fluidState = blockState.getFluidState();
    if (fluidState.is(FluidTags.LAVA)) return PathType.LAVA;
    if (isBurningBlock(blockState)) return PathType.FIRE;
    if (block instanceof DoorBlock door) {
      if ((Boolean)blockState.getValue(OPEN)) return PathType.DOOR_OPEN;
      return door.type().canOpenByHand() ? PathType.DOOR_WOOD_CLOSED : PathType.DOOR_IRON_CLOSED;
    }
    if (!blockState.is(BlockTags.FENCES) && !(block instanceof FenceGateBlock)) {
      if (!blockState.isPathfindable(PathComputationType.LAND)) return PathType.BLOCKED;
      return fluidState.is(FluidTags.WATER) ? PathType.WATER : PathType.OPEN;
    }
    return PathType.FENCE;
  }
}`;

const TAG_IDS = new Map([
  ["AIR", "minecraft:air"],
  ["TRAPDOORS", "minecraft:trapdoors"],
  ["SPELEOTHEMS", "minecraft:speleothems"],
  ["FENCES", "minecraft:fences"],
  ["PATHFINDING_OPEN", "minecraft:pathfinding/open"],
]);

const BLOCK_IDS: BlockIdConstants = {
  itemIds: new Map([
    ["LILY_PAD", "lily_pad"],
    ["POWDER_SNOW", "powder_snow"],
    ["CACTUS", "cactus"],
  ]),
  ids: new Map(),
};

function compiled(source: string, method: string, compileOptions = options()) {
  const value = compilePathMethod(source, method, compileOptions);
  if (!value) throw new Error(`missing ${method}`);
  return value;
}

describe("isPathfindable compiler", () => {
  test("compiles switches and state properties", () => {
    const door = compiled(DOOR, "isPathfindable", options());
    const schema = {
      ...EMPTY_SCHEMA,
      properties: [{ name: "open", kind: "boolean" as const, values: ["true", "false"] }],
      byField: new Map([["OPEN", { name: "open", kind: "boolean" as const, values: ["true", "false"] }]]),
    };
    expect(door.evaluate(context({ kind: "land", schema, state: new Map([["open", "true"]]) }))).toBe(true);
    expect(door.evaluate(context({ kind: "land", schema, state: new Map([["open", "false"]]) }))).toBe(false);
    expect(door.evaluate(context({ kind: "water", schema, state: new Map([["open", "true"]]) }))).toBe(false);
    expect(door.reads).toEqual(new Set(["OPEN"]));
  });

  test("compiles ternaries, fluid checks and super calls", () => {
    const snow = compiled(SNOW, "isPathfindable");
    const schema = {
      ...EMPTY_SCHEMA,
      properties: [{ name: "layers", kind: "integer" as const, values: ["1", "5"] }],
      byField: new Map([["LAYERS", { name: "layers", kind: "integer" as const, values: ["1", "5"] }]]),
    };
    expect(snow.evaluate(context({ kind: "land", schema, state: new Map([["layers", "4"]]) }))).toBe(true);
    expect(snow.evaluate(context({ kind: "land", schema, state: new Map([["layers", "5"]]) }))).toBe(false);
    expect(snow.evaluate(context({ kind: "water", schema, state: new Map([["layers", "1"]]) }))).toBe(false);

    const liquid = compiled(LIQUID, "isPathfindable");
    expect(liquid.evaluate(context({ kind: "land", fluidKind: "water" }))).toBe(true);
    expect(liquid.evaluate(context({ kind: "land", fluidKind: "lava" }))).toBe(false);

    const vegetation = compiled(VEGETATION, "isPathfindable");
    expect(vegetation.evaluate(context({ kind: "air", hasCollision: false }))).toBe(true);
    expect(vegetation.evaluate(context({ kind: "air", hasCollision: true, fullCube: true }))).toBe(false);
  });
});

describe("path type compiler", () => {
  const compileOptions = options({ blockIds: BLOCK_IDS, tagIds: TAG_IDS });
  const pathType = compiled(PATH_TYPE, "getPathTypeFromState", compileOptions);
  const burningType = compiled(
    PATH_TYPE,
    "getPathTypeFromState",
    options({ blockIds: BLOCK_IDS, tagIds: TAG_IDS, calls: new Map([["isBurningBlock", () => true]]) }),
  );
  const openProperty = { name: "open", kind: "boolean" as const, values: ["true", "false"] };
  const openSchema: StateSchema = {
    ...EMPTY_SCHEMA,
    properties: [openProperty],
    byField: new Map([["OPEN", openProperty]]),
  };
  const base = { schema: openSchema, tags: new Set<string>(), pathfindableLand: true };

  test("classifies air, tags, ids and fluids", () => {
    expect(pathType.evaluate(context({ ...base, tags: new Set(["minecraft:air"]) }))).toBe("open");
    expect(pathType.evaluate(context({ ...base, tags: new Set(["minecraft:trapdoors"]) }))).toBe("trapdoor");
    expect(pathType.evaluate(context({ ...base, blockId: "powder_snow" }))).toBe("powder_snow");
    expect(pathType.evaluate(context({ ...base, blockId: "cactus" }))).toBe("damaging");
    expect(pathType.evaluate(context({ ...base, tags: new Set(["minecraft:speleothems"]) }))).toBe("damage_cautious");
    expect(pathType.evaluate(context({ ...base, fluidKind: "lava" }))).toBe("lava");
    expect(burningType.evaluate(context(base))).toBe("fire");
  });

  test("classifies doors, fences, blocked and water", () => {
    expect(
      pathType.evaluate(
        context({
          ...base,
          extendsClass: name => name === "DoorBlock",
          state: new Map([["open", "true"]]),
        }),
      ),
    ).toBe("door_open");
    expect(
      pathType.evaluate(
        context({
          ...base,
          extendsClass: name => name === "DoorBlock",
          state: new Map([["open", "false"]]),
          doorOpenByHand: false,
        }),
      ),
    ).toBe("door_iron_closed");
    expect(pathType.evaluate(context({ ...base, tags: new Set(["minecraft:fences"]) }))).toBe("fence");
    expect(pathType.evaluate(context({ ...base, pathfindableLand: false }))).toBe("blocked");
    expect(pathType.evaluate(context({ ...base, fluidKind: "water" }))).toBe("water");
  });
});

describe("pathfinding sources", () => {
  test("reads door open-by-hand from BlockSetType", () => {
    const blockSets = `
      class BlockSetType {
        static final BlockSetType OAK = register(new BlockSetType("oak", true, true, false, null));
        static final BlockSetType IRON = register(new BlockSetType("iron", false, false, false, null));
      }
    `;
    const blocks = `
      class Blocks {
        static final Block OAK_DOOR = register(BlockItemIds.OAK_DOOR, p -> new DoorBlock(BlockSetType.OAK, p), Properties.of());
        static final Block IRON_DOOR = register(BlockItemIds.IRON_DOOR, p -> new DoorBlock(BlockSetType.IRON, p), Properties.of());
      }
    `;
    expect(parseDoorOpenByHand(blocks, blockSets)).toEqual(
      new Map([
        ["OAK_DOOR", true],
        ["IRON_DOOR", false],
      ]),
    );
  });

  test("reads fluid state and its waterlogged property", () => {
    const waterlogged = `class X { protected FluidState getFluidState(BlockState state) {
      return state.getValue(WATERLOGGED) ? Fluids.WATER.getSource(false) : super.getFluidState(state);
    } }`;
    expect(parseFluidKind(waterlogged)).toBe("waterlogged");
    expect(parseFluidProperty(waterlogged)).toBe("WATERLOGGED");
    expect(
      parseFluidKind(
        `class X { protected FluidState getFluidState(BlockState state) { return Fluids.LAVA.getSource(false); } }`,
      ),
    ).toBe("lava");
    expect(parseFluidKind(`class X { int value; }`)).toBeNull();
  });

  test("reads PathType tags and resolves them in enum order", () => {
    const pathType = `
      enum PathType {
        OPEN(1, BlockTags.PATHFINDING_OPEN),
        DROP_DOWN(2, BlockTags.PATHFINDING_DROP_DOWN),
        STICKY(3, BlockTags.PATHFINDING_STICKY);
      }
    `;
    const tags = new Map([
      ["PATHFINDING_OPEN", "minecraft:pathfinding/open"],
      ["PATHFINDING_DROP_DOWN", "minecraft:pathfinding/drop_down"],
      ["PATHFINDING_STICKY", "minecraft:pathfinding/sticky"],
    ]);
    const entries = parsePathTypeTags(pathType, tags);
    expect(entries).toEqual([
      ["minecraft:pathfinding/open", "open"],
      ["minecraft:pathfinding/drop_down", "drop_down"],
      ["minecraft:pathfinding/sticky", "sticky"],
    ]);
    expect(taggedPathType(new Set(["minecraft:pathfinding/sticky"]), entries)).toBe("sticky");
    expect(taggedPathType(new Set(["minecraft:pathfinding/open", "minecraft:pathfinding/sticky"]), entries)).toBe(
      "open",
    );
  });

  test("resolves a state-dependent value with contexts and canonical keys", () => {
    expect(
      conditionValueAt({ "context=above": false, "context=empty": true }, { values: new Map() }, EMPTY_SCHEMA, false),
    ).toBe(true);
    expect(
      conditionValueAt(
        { "waterlogged=true": true, "waterlogged=false": false },
        { values: new Map([["waterlogged", "true"]]) },
        EMPTY_SCHEMA,
        false,
      ),
    ).toBe(true);
    expect(
      conditionValueAt({ "facing=sideways": true }, { values: new Map([["facing", "north"]]) }, EMPTY_SCHEMA, false),
    ).toBe(true);
    expect(defaultPathfindable(context({ kind: "land", fullCube: true }))).toBe(false);
    expect(defaultPathfindable(context({ kind: "water", fluidKind: "water" }))).toBe(true);
  });
});

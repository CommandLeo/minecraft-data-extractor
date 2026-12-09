import { describe, expect, test } from "bun:test";

import { parseComparatorOutput } from "#features/blocks/parsers/comparator-output";
import { createConstantResolver } from "#features/blocks/parsers/constants";
import type { ClassSources, StateProperty, StateSchema } from "#features/blocks/shapes/state";

const PREFIX = "net/minecraft/world/level/block/";

type Classes = Record<string, string>;

function sourcesOf(classes: Classes): ClassSources {
  return {
    source: internal => classes[internal.split("/").pop() ?? ""],
    internalName: simple => {
      const name = simple.split(".").pop() ?? simple;
      return classes[name] === undefined ? undefined : `${PREFIX}${name}`;
    },
    header: () => null,
  };
}

function schemaOf(...properties: StateProperty[]): StateSchema {
  return {
    properties,
    byField: new Map(properties.map(property => [property.name.toUpperCase(), property])),
    defaults: new Map(),
    ignored: new Set(),
  };
}

function integer(name: string, min: number, max: number): StateProperty {
  const values: string[] = [];
  for (let value = min; value <= max; value++) values.push(String(value));
  return { name, kind: "integer", values, min };
}

function enumeration(name: string, values: string[]): StateProperty {
  return { name, kind: "enum", values, ordinalValues: values };
}

function parse(classes: Classes, target: string, schema: StateSchema, supers: Record<string, string> = {}) {
  const sources = sourcesOf(classes);
  return parseComparatorOutput(target, {
    sources,
    constants: createConstantResolver(classes),
    superClass: internal => {
      const name = internal.split("/").pop() ?? "";
      const parent = supers[name];
      return parent ? `${PREFIX}${parent}` : null;
    },
    schema,
  });
}

const SIGNATURE =
  "protected int getAnalogOutputSignal(BlockState state, Level level, BlockPos pos, Direction direction)";
const GATE = "protected boolean hasAnalogOutputSignal(BlockState state) { return true; }";

describe("comparator output", () => {
  test("evaluates a state expression per state", () => {
    const result = parse(
      {
        CakeBlock: `class CakeBlock extends Block {
          ${SIGNATURE} { return (7 - ((Integer) state.getValue(BITES))) * 2; }
          ${GATE}
        }`,
      },
      "CakeBlock",
      schemaOf(integer("bites", 0, 6)),
    );
    expect(result).toEqual({
      "bites=0": 14,
      "bites=1": 12,
      "bites=2": 10,
      "bites=3": 8,
      "bites=4": 6,
      "bites=5": 4,
      "bites=6": 2,
    });
  });

  test("collapses a state expression that never changes value", () => {
    const result = parse(
      {
        FlatBlock: `class FlatBlock extends Block {
          ${SIGNATURE} { return ((Integer) state.getValue(LEVEL)) * 0; }
          ${GATE}
        }`,
      },
      "FlatBlock",
      schemaOf(integer("level", 0, 8)),
    );
    expect(result).toBe(0);
  });

  test("follows a same-class helper and a constant alias", () => {
    const classes = {
      CakeBlock: `class CakeBlock extends Block {
        public static final int FULL_CAKE_SIGNAL = getOutputSignal(0);
        public static int getOutputSignal(int bitesTaken) { return (7 - bitesTaken) * 2; }
      }`,
      CandleCakeBlock: `class CandleCakeBlock extends Block {
        ${SIGNATURE} { return CakeBlock.FULL_CAKE_SIGNAL; }
        ${GATE}
      }`,
    };
    expect(parse(classes, "CandleCakeBlock", schemaOf())).toBe(14);
  });

  test("evaluates enum ordinals", () => {
    const result = parse(
      {
        CopperGolemStatueBlock: `class CopperGolemStatueBlock extends Block {
          ${SIGNATURE} { return ((CopperGolemStatueBlock.Pose) state.getValue(POSE)).ordinal() + 1; }
          ${GATE}
        }`,
      },
      "CopperGolemStatueBlock",
      schemaOf(enumeration("pose", ["standing", "sitting", "running", "star"])),
    );
    expect(result).toEqual({
      "pose=standing": 1,
      "pose=sitting": 2,
      "pose=running": 3,
      "pose=star": 4,
    });
  });

  test("falls back to the full range when a block entity decides the value", () => {
    const result = parse(
      {
        BarrelBlock: `class BarrelBlock extends Block {
          ${SIGNATURE} { return AbstractContainerMenu.getRedstoneSignalFromBlockEntity(level.getBlockEntity(pos)); }
          ${GATE}
        }`,
      },
      "BarrelBlock",
      schemaOf(),
    );
    expect(result).toEqual([[0, 15]]);
  });

  test("falls back when the method has more than one return", () => {
    const result = parse(
      {
        TwoReturnBlock: `class TwoReturnBlock extends Block {
          ${SIGNATURE} {
            if (level.isClientSide()) { return 0; }
            return 7;
          }
          ${GATE}
        }`,
      },
      "TwoReturnBlock",
      schemaOf(),
    );
    expect(result).toEqual([[0, 15]]);
  });

  test("uses the runtime range table for unbounded and narrow outputs", () => {
    const classes = {
      CommandBlock: `class CommandBlock extends Block {
        ${SIGNATURE} {
          return level.getBlockEntity(pos) instanceof CommandBlockEntity command
            ? command.getCommandBlock().getSuccessCount()
            : 0;
        }
        ${GATE}
      }`,
      ShelfBlock: `class ShelfBlock extends Block {
        ${SIGNATURE} {
          if (level.isClientSide()) { return 0; }
          return 7;
        }
        ${GATE}
      }`,
    };
    expect(parse(classes, "CommandBlock", schemaOf())).toEqual([[0, 2147483647]]);
    expect(parse(classes, "ShelfBlock", schemaOf())).toEqual([[0, 7]]);
  });

  test("an exact value wins over the runtime range table", () => {
    const result = parse(
      {
        ShelfBlock: `class ShelfBlock extends Block {
          ${SIGNATURE} { return 5; }
          ${GATE}
        }`,
      },
      "ShelfBlock",
      schemaOf(),
    );
    expect(result).toBe(5);
  });

  test("inherits the methods from the parent class", () => {
    const result = parse(
      {
        ParentBlock: `class ParentBlock extends Block {
          ${SIGNATURE} { return state.getValue(LEVEL); }
          ${GATE}
        }`,
        ChildBlock: "class ChildBlock extends ParentBlock {}",
      },
      "ChildBlock",
      schemaOf(integer("level", 0, 8)),
      { ChildBlock: "ParentBlock" },
    );
    expect(result).toEqual({
      "level=0": 0,
      "level=1": 1,
      "level=2": 2,
      "level=3": 3,
      "level=4": 4,
      "level=5": 5,
      "level=6": 6,
      "level=7": 7,
      "level=8": 8,
    });
  });

  test("a block without the gate emits nothing", () => {
    expect(parse({ StoneBlock: "class StoneBlock extends Block {}" }, "StoneBlock", schemaOf())).toBeNull();
  });
});

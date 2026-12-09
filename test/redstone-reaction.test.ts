import { describe, expect, test } from "bun:test";

import { parseJavaSource } from "#core/java";
import { RedstoneReactionAnalyzer } from "#features/blocks/parsers/redstone-reaction";

type Classes = Record<string, string>;

function reaction(classes: Classes, target: string): string {
  const trees = new Map(Object.entries(classes).map(([name, source]) => [name, parseJavaSource(source)]));
  return new RedstoneReactionAnalyzer(trees).analyze(target);
}

const SIGNATURE =
  "protected void neighborChanged(BlockState state, Level level, BlockPos pos, Block block, Orientation orientation, boolean moved)";

describe("redstone reaction", () => {
  test("an immediate write with flag 2 is a shape update", () => {
    expect(
      reaction(
        {
          SampleBlock: `class SampleBlock extends Block {
            ${SIGNATURE} {
              boolean signal = level.hasNeighborSignal(pos);
              if (signal != state.getValue(POWERED)) {
                level.setBlock(pos, state.setValue(POWERED, signal), 2);
              }
            }
          }`,
        },
        "SampleBlock",
      ),
    ).toBe("shape");
  });

  test("setBlockAndUpdate and flag 1 are full updates", () => {
    const classes = {
      UpdateBlock: `class UpdateBlock extends Block {
        ${SIGNATURE} {
          if (level.hasNeighborSignal(pos)) {
            level.setBlockAndUpdate(pos, state);
          }
        }
      }`,
      NeighbourBlock: `class NeighbourBlock extends Block {
        ${SIGNATURE} {
          if (level.hasNeighborSignal(pos)) {
            level.setBlock(pos, state, 3);
          }
        }
      }`,
    };
    expect(reaction(classes, "UpdateBlock")).toBe("full");
    expect(reaction(classes, "NeighbourBlock")).toBe("full");
  });

  test("a scheduled state change is scheduled", () => {
    expect(
      reaction(
        {
          TorchBlock: `class TorchBlock extends Block {
            ${SIGNATURE} {
              if (level.hasNeighborSignal(pos)) {
                level.scheduleTick(pos, this, 2);
              }
            }
            protected void tick(BlockState state, ServerLevel level, BlockPos pos, RandomSource random) {
              level.setBlock(pos, state.setValue(LIT, false), 2);
            }
          }`,
        },
        "TorchBlock",
      ),
    ).toBe("scheduled");
  });

  test("a signal-gated removal is a full update", () => {
    expect(
      reaction(
        {
          TntBlock: `class TntBlock extends Block {
            ${SIGNATURE} {
              if (level.hasNeighborSignal(pos) && prime(level, pos)) {
                level.removeBlock(pos, false);
              }
            }
            public static boolean prime(Level level, BlockPos pos) {
              return true;
            }
          }`,
        },
        "TntBlock",
      ),
    ).toBe("full");
  });

  test("a support removal does not mask a scheduled reaction", () => {
    expect(
      reaction(
        {
          DiodeBlock: `class DiodeBlock extends Block {
            ${SIGNATURE} {
              if (state.canSurvive(level, pos)) {
                this.checkTickOnNeighbor(level, pos, state);
              } else {
                level.removeBlock(pos, false);
              }
            }
            protected void checkTickOnNeighbor(Level level, BlockPos pos, BlockState state) {
              if (level.hasNeighborSignal(pos)) {
                level.scheduleTick(pos, this, 2);
              }
            }
            protected void tick(BlockState state, ServerLevel level, BlockPos pos, RandomSource random) {
              level.setBlock(pos, state.setValue(POWERED, true), 2);
            }
          }`,
        },
        "DiodeBlock",
      ),
    ).toBe("scheduled");
  });

  test("a reaction without a state write only touches the block entity", () => {
    expect(
      reaction(
        {
          CommandBlock: `class CommandBlock extends Block {
            ${SIGNATURE} {
              if (level.hasNeighborSignal(pos)) {
                level.scheduleTick(pos, this, 1);
              }
            }
            protected void tick(BlockState state, ServerLevel level, BlockPos pos, RandomSource random) {
              this.execute(state, level, pos);
            }
            private void execute(BlockState state, ServerLevel level, BlockPos pos) {}
          }`,
        },
        "CommandBlock",
      ),
    ).toBe("block_entity");
  });

  test("a class without a signal read does nothing", () => {
    expect(
      reaction(
        {
          SpongeBlock: `class SpongeBlock extends Block {
            ${SIGNATURE} {
              this.tryAbsorbWater(level, pos);
            }
            private void tryAbsorbWater(Level level, BlockPos pos) {
              level.setBlock(pos, Blocks.WET_SPONGE.defaultBlockState(), 2);
            }
          }`,
        },
        "SpongeBlock",
      ),
    ).toBe("none");
  });

  test("a subclass inherits its parent reaction", () => {
    const parent = `class ParentBlock extends Block {
      ${SIGNATURE} {
        if (level.hasNeighborSignal(pos)) {
          level.setBlock(pos, state, 2);
        }
      }
    }`;
    expect(reaction({ ParentBlock: parent, ChildBlock: "class ChildBlock extends ParentBlock {}" }, "ChildBlock")).toBe(
      "shape",
    );
  });

  test("follows a helper call on the same class", () => {
    expect(
      reaction(
        {
          HopperBlock: `class HopperBlock extends Block {
            ${SIGNATURE} {
              this.checkPoweredState(level, pos, state);
            }
            private void checkPoweredState(Level level, BlockPos pos, BlockState state) {
              if (!level.hasNeighborSignal(pos)) {
                level.setBlock(pos, state.setValue(ENABLED, true), 2);
              }
            }
          }`,
        },
        "HopperBlock",
      ),
    ).toBe("shape");
  });

  test("resolves overloads by argument type", () => {
    const base = `class BaseRailBlock extends Block {
      protected void updateState(BlockState state, Level level, BlockPos pos, Block block) {}
      protected void updateState(BlockState state, Level level, BlockPos pos, boolean moved) {
        level.setBlockAndUpdate(pos, state);
      }
      ${SIGNATURE} {
        this.updateState(state, level, pos, block);
      }
    }`;
    expect(
      reaction(
        { BaseRailBlock: base, DetectorRailBlock: "class DetectorRailBlock extends BaseRailBlock {}" },
        "DetectorRailBlock",
      ),
    ).toBe("none");
    expect(
      reaction(
        {
          BaseRailBlock: base,
          PoweredRailBlock: `class PoweredRailBlock extends BaseRailBlock {
            protected void updateState(BlockState state, Level level, BlockPos pos, Block block) {
              if (level.hasNeighborSignal(pos)) {
                level.setBlockAndUpdate(pos, state);
              }
            }
          }`,
        },
        "PoweredRailBlock",
      ),
    ).toBe("full");
  });

  test("follows a call on a newly created helper", () => {
    expect(
      reaction(
        {
          RailState: `class RailState {
            void place(Level level, BlockPos pos, BlockState state) {
              level.setBlockAndUpdate(pos, state);
            }
          }`,
          RailBlock: `class RailBlock extends Block {
            ${SIGNATURE} {
              if (level.hasNeighborSignal(pos)) {
                new RailState().place(level, pos, state);
              }
            }
          }`,
        },
        "RailBlock",
      ),
    ).toBe("full");
  });
});

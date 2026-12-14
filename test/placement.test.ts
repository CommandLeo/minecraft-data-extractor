import { describe, expect, test } from "bun:test";

import { getJavaParser } from "#core/java";
import { familyFallback } from "#features/blocks/modules/placement";
import { createPlacementParser, type PlacementConstants } from "#features/blocks/parsers/placement";
import type { ClassSources } from "#features/blocks/shapes/state";
import type { PlacementTerm } from "#types/block";

function term(relation: PlacementTerm["relation"] | null, predicate: string, negated = false): PlacementTerm {
  return {
    ...(relation ? { relation } : {}),
    predicate,
    ...(negated ? { negated: true } : {}),
  };
}

function blockField(tag: string) {
  return getJavaParser()
    .parse(`class Blocks { Block X = register("x", p -> new NetherFungusBlock(BlockTags.${tag}, p)); }`)
    .rootNode.descendantsOfType("field_declaration")[0]!;
}

const constants: PlacementConstants = {
  blocks: new Map([
    ["SAND", "sand"],
    ["RED_SAND", "red_sand"],
    ["FARMLAND", "farmland"],
    ["HOPPER", "hopper"],
    ["CAVE_VINES_PLANT", "cave_vines_plant"],
    ["PISTON", "piston"],
    ["STICKY_PISTON", "sticky_piston"],
  ]),
  tags: new Map([
    ["SUPPORTS_CACTUS", "supports_cactus"],
    ["FIRE", "fire"],
    ["SUPPORTS_WARPED_FUNGUS", "supports_warped_fungus"],
    ["SUPPORTS_CRIMSON_FUNGUS", "supports_crimson_fungus"],
    ["SUPPORTS_VEGETATION", "supports_vegetation"],
    ["SUPPORTS_CROPS", "supports_crops"],
    ["SUPPORTS_MANGROVE_PROPAGULE", "supports_mangrove_propagule"],
    ["SUPPORTS_HANGING_MANGROVE_PROPAGULE", "supports_hanging_mangrove_propagule"],
  ]),
};

function classSources(classes: Record<string, string>): ClassSources {
  const byName = new Map(Object.keys(classes).map(name => [name, `test/${name}`]));
  return {
    source: internalName => classes[internalName.slice("test/".length)],
    internalName: simpleName => byName.get(simpleName),
    header: internalName => {
      const source = classes[internalName.slice("test/".length)];
      if (!source) return null;
      const superName = source.match(/class\s+\w+\s+extends\s+(\w+)/)?.[1];
      const fields = /^\s*enum\s+/.test(source)
        ? [...source.matchAll(/\b([A-Z][A-Z0-9_]*)\b/g)].map(m => ({
            name: m[1]!,
            descriptor: "",
            access: 0x4000,
          }))
        : [];
      return {
        thisClass: internalName,
        superClass: superName ? `test/${superName}` : null,
        interfaces: [],
        methodNames: new Set([...source.matchAll(/\b(?:boolean|void|int|double)\s+(\w+)\s*\(/g)].map(m => m[1]!)),
        fields,
        blockFieldRefs: [],
        blockTagRefs: [],
      };
    },
  };
}

function parse(classes: Record<string, string>, className: string) {
  return createPlacementParser(classSources(classes), constants).parse(className);
}

describe("placement conditions", () => {
  test("cactus combines side guards with below and above conditions", () => {
    const result = parse(
      {
        CactusBlock: `
          class CactusBlock {
            protected boolean canSurvive(BlockState state, LevelReader level, BlockPos pos) {
              for (Direction direction : Plane.HORIZONTAL) {
                BlockState neighbor = level.getBlockState(pos.relative(direction));
                if (neighbor.isSolid() || level.getFluidState(pos.relative(direction)).is(FluidTags.LAVA)) {
                  return false;
                }
              }
              BlockState belowState = level.getBlockState(pos.below());
              return (belowState.is(this) || belowState.is(BlockTags.SUPPORTS_CACTUS))
                && !level.getBlockState(pos.above()).liquid();
            }
          }`,
      },
      "CactusBlock",
    );

    expect(result.conditions).toEqual([
      [term("below", "self"), term("below", "tag=minecraft:supports_cactus")],
      [term("above", "liquid", true)],
      [term("sides", "lava", true)],
      [term("sides", "solid", true)],
    ]);
    expect(result.complex).toBe(false);
  });

  test("wall torch follows the static overload and resolves the attached face", () => {
    const result = parse(
      {
        WallTorchBlock: `
          class WallTorchBlock {
            protected boolean canSurvive(BlockState state, LevelReader level, BlockPos pos) {
              return canSurvive(level, pos, state.getValue(FACING));
            }
            public static boolean canSurvive(LevelReader level, BlockPos pos, Direction facing) {
              BlockPos relativePos = pos.relative(facing.getOpposite());
              BlockState relativeState = level.getBlockState(relativePos);
              return relativeState.isFaceSturdy(level, relativePos, facing);
            }
          }`,
      },
      "WallTorchBlock",
    );

    expect(result.conditions).toEqual([[term("attached", "full")]]);
  });

  test("floor torch uses the center support shape", () => {
    const result = parse(
      {
        BaseTorchBlock: `
          class BaseTorchBlock {
            protected boolean canSurvive(BlockState state, LevelReader level, BlockPos pos) {
              return canSupportCenter(level, pos.below(), Direction.UP);
            }
          }`,
      },
      "BaseTorchBlock",
    );

    expect(result.conditions).toEqual([[term("below", "topFaceCenter")]]);
  });

  test("mayPlaceOn reads the block below", () => {
    const result = parse(
      {
        VegetationBlock: `
          class VegetationBlock {
            protected boolean mayPlaceOn(BlockState state, BlockGetter level, BlockPos pos) {
              return state.is(BlockTags.SUPPORTS_VEGETATION);
            }
          }`,
      },
      "VegetationBlock",
    );

    expect(result.conditions).toEqual([[term("below", "tag=minecraft:supports_vegetation")]]);
  });

  test("crop follows its light helper and super.canSurvive", () => {
    const result = parse(
      {
        CropBlock: `
          class CropBlock extends VegetationBlock {
            protected boolean canSurvive(BlockState state, LevelReader level, BlockPos pos) {
              return hasSufficientLight(level, pos) && super.canSurvive(state, level, pos);
            }
            protected static boolean hasSufficientLight(LevelReader level, BlockPos pos) {
              return level.getRawBrightness(pos, 0) >= 8;
            }
          }`,
        VegetationBlock: `
          class VegetationBlock {
            protected boolean canSurvive(BlockState state, LevelReader level, BlockPos pos) {
              BlockPos below = pos.below();
              return this.mayPlaceOn(level.getBlockState(below), level, below);
            }
            protected boolean mayPlaceOn(BlockState state, BlockGetter level, BlockPos pos) {
              return state.is(BlockTags.SUPPORTS_VEGETATION);
            }
          }`,
      },
      "CropBlock",
    );

    expect(result.conditions).toEqual([[term("below", "tag=minecraft:supports_vegetation")], [term(null, "light>=8")]]);
  });

  test("a computed direction uses a face-agnostic center support", () => {
    const result = parse(
      {
        LanternBlock: `
          class LanternBlock {
            protected boolean canSurvive(BlockState state, LevelReader level, BlockPos pos) {
              Direction direction = getConnectedDirection(state).getOpposite();
              return Block.canSupportCenter(level, pos.relative(direction), direction.getOpposite());
            }
            protected static Direction getConnectedDirection(BlockState state) {
              return state.getValue(HANGING) ? Direction.DOWN : Direction.UP;
            }
          }`,
      },
      "LanternBlock",
    );

    expect(result.conditions).toEqual([[term("attached", "center")]]);
  });

  test("emptyBlock maps to the air predicate", () => {
    const result = parse(
      {
        CarpetBlock: `
          class CarpetBlock {
            protected boolean canSurvive(BlockState state, LevelReader level, BlockPos pos) {
              return !level.isEmptyBlock(pos.below());
            }
          }`,
      },
      "CarpetBlock",
    );

    expect(result.conditions).toEqual([[term("below", "air", true)]]);
  });

  test("a negated support guard becomes a positive condition", () => {
    const result = parse(
      {
        RailBlock: `
          class RailBlock {
            protected boolean canSurvive(BlockState state, LevelReader level, BlockPos pos) {
              if (!state.isFaceSturdy(level, pos.below(), Direction.UP)) {
                return false;
              }
              return true;
            }
          }`,
      },
      "RailBlock",
    );

    expect(result.conditions).toEqual([[term("below", "topFaceFull")]]);
  });

  test("follows generic boolean helpers", () => {
    const result = parse(
      {
        RedstoneWireBlock: `
          class RedstoneWireBlock {
            protected boolean canSurvive(BlockState state, LevelReader level, BlockPos pos) {
              BlockPos below = pos.below();
              BlockState belowState = level.getBlockState(below);
              return this.canSurviveOn(level, below, belowState);
            }
            private boolean canSurviveOn(BlockGetter level, BlockPos relativePos, BlockState relativeState) {
              return relativeState.isFaceSturdy(level, relativePos, Direction.UP)
                || relativeState.is(Blocks.HOPPER);
            }
          }`,
      },
      "RedstoneWireBlock",
    );

    expect(result.conditions).toEqual([[term("below", "block=minecraft:hopper"), term("below", "topFaceFull")]]);
  });

  test("helper parameters bound to a neighbour keep that relation", () => {
    const result = parse(
      {
        LadderBlock: `
          class LadderBlock {
            protected boolean canSurvive(BlockState state, LevelReader level, BlockPos pos) {
              Direction direction = state.getValue(FACING);
              return this.canAttachTo(level, pos.relative(direction.getOpposite()), direction);
            }
            private boolean canAttachTo(BlockGetter level, BlockPos pos, Direction direction) {
              BlockState blockState = level.getBlockState(pos);
              return blockState.isFaceSturdy(level, pos, direction);
            }
          }`,
      },
      "LadderBlock",
    );

    expect(result.conditions).toEqual([[term("attached", "full")]]);
  });

  test("state branches become a condition map", () => {
    const result = parse(
      {
        BlockStateProperties: `
          class BlockStateProperties {
            public static final EnumProperty<DoubleBlockHalf> HALF = EnumProperty.create("half", DoubleBlockHalf.class);
          }`,
        DoubleBlockHalf: `enum DoubleBlockHalf { LOWER, UPPER }`,
        DoorBlock: `
          class DoorBlock {
            public static final EnumProperty<DoubleBlockHalf> HALF = BlockStateProperties.HALF;
            protected void createBlockStateDefinition(Builder<Block, BlockState> builder) {
              builder.add(HALF);
            }
            protected boolean canSurvive(BlockState state, LevelReader level, BlockPos pos) {
              BlockPos below = pos.below();
              BlockState belowState = level.getBlockState(below);
              return state.getValue(HALF) == DoubleBlockHalf.LOWER
                ? belowState.isFaceSturdy(level, below, Direction.UP)
                : belowState.is(this);
            }
          }`,
      },
      "DoorBlock",
    );

    expect(result.conditions).toEqual({
      "half=lower": [[term("below", "topFaceFull")]],
      "half=upper": [[term("below", "self")]],
    });
  });

  test("if branches become a condition map and ignore the neighbour's half", () => {
    const result = parse(
      {
        BlockStateProperties: `
          class BlockStateProperties {
            public static final EnumProperty<DoubleBlockHalf> HALF = EnumProperty.create("half", DoubleBlockHalf.class);
          }`,
        DoubleBlockHalf: `enum DoubleBlockHalf { LOWER, UPPER }`,
        VegetationBlock: `
          class VegetationBlock {
            protected boolean canSurvive(BlockState state, LevelReader level, BlockPos pos) {
              BlockPos below = pos.below();
              return this.mayPlaceOn(level.getBlockState(below), level, below);
            }
            protected boolean mayPlaceOn(BlockState state, BlockGetter level, BlockPos pos) {
              return state.is(BlockTags.SUPPORTS_VEGETATION);
            }
          }`,
        DoublePlantBlock: `
          class DoublePlantBlock extends VegetationBlock {
            public static final EnumProperty<DoubleBlockHalf> HALF = BlockStateProperties.HALF;
            protected void createBlockStateDefinition(Builder<Block, BlockState> builder) {
              builder.add(HALF);
            }
            protected boolean canSurvive(BlockState state, LevelReader level, BlockPos pos) {
              if (state.getValue(HALF) != DoubleBlockHalf.UPPER) {
                return super.canSurvive(state, level, pos);
              }
              BlockState belowState = level.getBlockState(pos.below());
              return belowState.is(this) && belowState.getValue(HALF) == DoubleBlockHalf.LOWER;
            }
          }`,
      },
      "DoublePlantBlock",
    );

    expect(result.conditions).toEqual({
      "half=lower": [[term("below", "tag=minecraft:supports_vegetation")]],
      "half=upper": [[term("below", "self")]],
    });
  });

  test("constructor tag fields resolve per block", () => {
    const parser = createPlacementParser(
      classSources({
        NetherFungusBlock: `
          class NetherFungusBlock {
            private final TagKey<Block> supportBlocks;
            protected NetherFungusBlock(TagKey<Block> supportBlocks, Properties p) {
              this.supportBlocks = supportBlocks;
            }
            protected boolean mayPlaceOn(BlockState state, BlockGetter level, BlockPos pos) {
              return state.is(this.supportBlocks);
            }
          }`,
      }),
      constants,
    );
    expect(parser.parse("NetherFungusBlock", "warped_fungus", blockField("SUPPORTS_WARPED_FUNGUS")).conditions).toEqual(
      [[term("below", "tag=minecraft:supports_warped_fungus")]],
    );
    expect(
      parser.parse("NetherFungusBlock", "crimson_fungus", blockField("SUPPORTS_CRIMSON_FUNGUS")).conditions,
    ).toEqual([[term("below", "tag=minecraft:supports_crimson_fungus")]]);
  });

  test("OR across relations becomes one clause", () => {
    const result = parse(
      {
        FireBlock: `
          class FireBlock {
            protected boolean canSurvive(BlockState state, LevelReader level, BlockPos pos) {
              return state.isFaceSturdy(level, pos.below(), Direction.UP)
                || level.getBlockState(pos.above()).is(BlockTags.FIRE);
            }
          }`,
      },
      "FireBlock",
    );

    expect(result.conditions).toEqual([[term("below", "topFaceFull"), term("above", "tag=minecraft:fire")]]);
  });

  test("early return true combines with the later return", () => {
    const result = parse(
      {
        CaneBlock: `
          class CaneBlock {
            protected boolean canSurvive(BlockState state, LevelReader level, BlockPos pos) {
              if (level.getBlockState(pos.below()).is(this)) return true;
              return level.getBlockState(pos.below()).is(BlockTags.SUPPORTS_CACTUS);
            }
          }`,
      },
      "CaneBlock",
    );

    expect(result.conditions).toEqual([[term("below", "self"), term("below", "tag=minecraft:supports_cactus")]]);
  });

  test("collision face emptiness maps to the collision face property", () => {
    const result = parse(
      {
        SeaPickleBlock: `
          class SeaPickleBlock {
            protected boolean mayPlaceOn(BlockState state, BlockGetter level, BlockPos pos) {
              return !state.getCollisionShape(level, pos).getFaceShape(Direction.UP).isEmpty()
                || state.isFaceSturdy(level, pos, Direction.UP);
            }
          }`,
      },
      "SeaPickleBlock",
    );

    expect(result.conditions).toEqual([[term("below", "topFaceCollision", true), term("below", "topFaceFull")]]);
  });

  test("inherited constructor fields resolve growth direction and plant blocks", () => {
    const result = parse(
      {
        GrowingPlantBlock: `
          class GrowingPlantBlock {
            protected final Direction growthDirection;
            protected GrowingPlantBlock(Properties properties, Direction growthDirection, VoxelShape shape, boolean ticks) {
              this.growthDirection = growthDirection;
            }
            protected abstract GrowingPlantHeadBlock getHeadBlock();
            protected abstract Block getBodyBlock();
            protected boolean canSurvive(BlockState state, LevelReader level, BlockPos pos) {
              BlockPos attachedToPos = pos.relative(this.growthDirection.getOpposite());
              BlockState attachedToState = level.getBlockState(attachedToPos);
              return attachedToState.is(this.getHeadBlock())
                || attachedToState.is(this.getBodyBlock())
                || attachedToState.isFaceSturdy(level, attachedToPos, this.growthDirection);
            }
          }`,
        GrowingPlantHeadBlock: `
          abstract class GrowingPlantHeadBlock extends GrowingPlantBlock {
            protected GrowingPlantHeadBlock(Properties properties, Direction growthDirection, VoxelShape shape, boolean ticks, double probability) {
              super(properties, growthDirection, shape, ticks);
            }
            protected GrowingPlantHeadBlock getHeadBlock() {
              return this;
            }
          }`,
        CaveVinesBlock: `
          class CaveVinesBlock extends GrowingPlantHeadBlock {
            public CaveVinesBlock(Properties properties) {
              super(properties, Direction.DOWN, SHAPE, false, 0.1);
            }
            protected Block getBodyBlock() {
              return Blocks.CAVE_VINES_PLANT;
            }
          }`,
      },
      "CaveVinesBlock",
    );

    expect(result.conditions).toEqual([
      [term("above", "block=minecraft:cave_vines_plant"), term("above", "bottomFaceFull"), term("above", "self")],
    ]);
  });

  test("a ternary block variable matches either constant", () => {
    const result = parse(
      {
        PistonType: `enum PistonType { DEFAULT, STICKY }`,
        PistonHeadBlock: `
          class PistonHeadBlock {
            public static final EnumProperty<PistonType> TYPE = EnumProperty.create("type", PistonType.class);
            protected void createBlockStateDefinition(Builder<Block, BlockState> builder) {
              builder.add(TYPE);
            }
            protected boolean canSurvive(BlockState state, LevelReader level, BlockPos pos) {
              BlockState base = level.getBlockState(pos.relative(state.getValue(FACING).getOpposite()));
              Block baseBlock = state.getValue(TYPE) == PistonType.DEFAULT ? Blocks.PISTON : Blocks.STICKY_PISTON;
              return base.is(baseBlock);
            }
          }`,
      },
      "PistonHeadBlock",
    );

    expect(result.conditions).toEqual([
      [term("attached", "block=minecraft:piston"), term("attached", "block=minecraft:sticky_piston")],
    ]);
  });

  test("a helper state getter becomes a condition map", () => {
    const result = parse(
      {
        MangrovePropaguleBlock: `
          class MangrovePropaguleBlock {
            public static final BooleanProperty HANGING = BooleanProperty.create("hanging");
            protected void createBlockStateDefinition(Builder<Block, BlockState> builder) {
              builder.add(HANGING);
            }
            protected boolean canSurvive(BlockState state, LevelReader level, BlockPos pos) {
              return isHanging(state)
                ? level.getBlockState(pos.above()).is(BlockTags.SUPPORTS_HANGING_MANGROVE_PROPAGULE)
                : level.getBlockState(pos.below()).is(BlockTags.SUPPORTS_MANGROVE_PROPAGULE);
            }
            protected static boolean isHanging(BlockState state) {
              return state.getValue(HANGING);
            }
          }`,
      },
      "MangrovePropaguleBlock",
    );

    expect(result.conditions).toEqual({
      "hanging=false": [[term("below", "tag=minecraft:supports_mangrove_propagule")]],
      "hanging=true": [[term("above", "tag=minecraft:supports_hanging_mangrove_propagule")]],
    });
  });

  test("a vertical direction property picks the support face", () => {
    const result = parse(
      {
        VerticalProperties: `
          class VerticalProperties {
            public static final EnumProperty<VerticalDirection> VERTICAL_DIRECTION = EnumProperty.create("vertical_direction", VerticalDirection.class);
          }`,
        VerticalDirection: `enum VerticalDirection { DOWN, UP }`,
        SpeleothemBlock: `
          class SpeleothemBlock {
            public static final EnumProperty<VerticalDirection> TIP_DIRECTION = VerticalProperties.VERTICAL_DIRECTION;
            protected void createBlockStateDefinition(Builder<Block, BlockState> builder) {
              builder.add(TIP_DIRECTION);
            }
            protected boolean canSurvive(BlockState state, LevelReader level, BlockPos pos) {
              return isValidSpeleothemPlacement(level, pos, state.getValue(TIP_DIRECTION));
            }
            private boolean isValidSpeleothemPlacement(LevelReader level, BlockPos pos, Direction tipDirection) {
              BlockPos behindPos = pos.relative(tipDirection.getOpposite());
              BlockState behindState = level.getBlockState(behindPos);
              return behindState.isFaceSturdy(level, behindPos, tipDirection);
            }
          }`,
      },
      "SpeleothemBlock",
    );

    expect(result.conditions).toEqual({
      "vertical_direction=down": [[term("above", "bottomFaceFull")]],
      "vertical_direction=up": [[term("below", "topFaceFull")]],
    });
  });

  test("a switch helper resolves the attachment direction per state", () => {
    const result = parse(
      {
        BellAttachType: `enum BellAttachType { FLOOR, CEILING, SINGLE_WALL, DOUBLE_WALL }`,
        BellDirection: `enum BellDirection { DOWN, UP, NORTH, EAST, SOUTH, WEST }`,
        FaceAttachedHorizontalDirectionalBlock: `
          class FaceAttachedHorizontalDirectionalBlock {
            public static boolean canAttach(LevelReader level, BlockPos pos, Direction direction) {
              BlockPos relative = pos.relative(direction);
              return level.getBlockState(relative).isFaceSturdy(level, relative, direction.getOpposite());
            }
          }`,
        BellBlock: `
          class BellBlock {
            public static final EnumProperty<BellAttachType> ATTACHMENT = EnumProperty.create("attachment", BellAttachType.class);
            public static final EnumProperty<BellDirection> FACING = EnumProperty.create("facing", BellDirection.class);
            protected void createBlockStateDefinition(Builder<Block, BlockState> builder) {
              builder.add(ATTACHMENT, FACING);
            }
            protected boolean canSurvive(BlockState state, LevelReader level, BlockPos pos) {
              Direction connectionDir = getConnectedDirection(state).getOpposite();
              return connectionDir == Direction.UP
                ? canSupportCenter(level, pos.above(), Direction.DOWN)
                : FaceAttachedHorizontalDirectionalBlock.canAttach(level, pos, connectionDir);
            }
            private static Direction getConnectedDirection(BlockState state) {
              return switch ((BellAttachType)state.getValue(ATTACHMENT)) {
                case FLOOR -> Direction.UP;
                case CEILING -> Direction.DOWN;
                default -> ((BellDirection)state.getValue(FACING)).getOpposite();
              };
            }
          }`,
      },
      "BellBlock",
    );

    expect(result.conditions).toEqual({
      "attachment=ceiling": [[term("above", "bottomFaceCenter")]],
      "attachment=double_wall": [[term("attached", "full")]],
      "attachment=floor": [[term("below", "topFaceFull")]],
      "attachment=single_wall": [[term("attached", "full")]],
    });
  });

  test("family fallbacks summarize the multiface and chorus families", () => {
    const chain: Record<string, string | null> = {
      GlowLichenBlock: "MultifaceSpreadeableBlock",
      MultifaceSpreadeableBlock: "MultifaceBlock",
      MultifaceBlock: "Block",
      ChorusPlantBlock: "PipeBlock",
      CoralBlock: "Block",
      Block: null,
    };
    const sources: ClassSources = {
      source: () => undefined,
      internalName: name => `test/${name}`,
      header: internalName => {
        const name = internalName.slice("test/".length);
        return name in chain
          ? {
              thisClass: internalName,
              superClass: chain[name] ? `test/${chain[name]}` : null,
              interfaces: [],
              methodNames: new Set(),
              fields: [],
              blockFieldRefs: [],
              blockTagRefs: [],
            }
          : null;
      },
    };

    expect(familyFallback("GlowLichenBlock", sources)).toEqual([[term("attached", "full")]]);
    expect(familyFallback("ChorusPlantBlock", sources)).toEqual([
      [term("below", "self"), term("below", "tag=minecraft:supports_chorus_plant"), term("sides", "self")],
    ]);
    expect(familyFallback("CoralBlock", sources)).toBeNull();
  });

  test("reads isSolidRender as a neighbour support rule", () => {
    const result = parse(
      {
        MushroomBlock: `
          class MushroomBlock {
            protected boolean mayPlaceOn(BlockState state, BlockGetter level, BlockPos pos) {
              return state.isSolidRender();
            }
          }`,
      },
      "MushroomBlock",
    );
    expect(result.conditions).toEqual([[term("below", "solidRender")]]);
  });

  test("mushrooms fall back to their light and support rule", () => {
    const sources = classSources({ MushroomBlock: "class MushroomBlock {}" });
    expect(familyFallback("MushroomBlock", sources)).toEqual([
      [term("below", "tag=minecraft:overrides_mushroom_light_requirement")],
      [term(null, "light<13"), term("below", "solidRender")],
    ]);
  });

  test("a decaying canSurvive is not a placement condition", () => {
    const result = parse(
      {
        PathBlock: `
          class PathBlock {
            private final Block baseBlock;
            protected PathBlock(Block baseBlock, Properties properties) {
              super(properties);
              this.baseBlock = baseBlock;
            }
            protected boolean canSurvive(BlockState state, LevelReader level, BlockPos pos) {
              return !level.getBlockState(pos.above()).isSolid();
            }
            protected void tick(BlockState state, ServerLevel level, BlockPos pos, RandomSource random) {
              this.turnToBaseBlock(null, state, level, pos);
            }
            public void turnToBaseBlock(Entity source, BlockState state, Level level, BlockPos pos) {
              BlockState newState = pushEntitiesUp(state, this.baseBlock.defaultBlockState(), level, pos);
              level.setBlockAndUpdate(pos, newState);
            }
          }`,
      },
      "PathBlock",
    );

    expect(result.conditions).toEqual([]);
    expect(result.complex).toBe(false);
  });

  test("a state getter used as a condition resolves through its field alias", () => {
    const result = parse(
      {
        BlockStateProperties: `
          class BlockStateProperties {
            public static final BooleanProperty BOTTOM = BooleanProperty.create("bottom");
          }`,
        MossyCarpetBlock: `
          class MossyCarpetBlock {
            public static final BooleanProperty BASE = BlockStateProperties.BOTTOM;
            protected void createBlockStateDefinition(Builder<Block, BlockState> builder) {
              builder.add(BASE);
            }
            protected boolean canSurvive(BlockState state, LevelReader level, BlockPos pos) {
              BlockState belowState = level.getBlockState(pos.below());
              return state.getValue(BASE) ? !belowState.isAir() : belowState.is(this) && belowState.getValue(BASE);
            }
          }`,
      },
      "MossyCarpetBlock",
    );

    expect(result.conditions).toEqual({
      "bottom=false": [[term("below", "self")]],
      "bottom=true": [[term("below", "air", true)]],
    });
  });

  test("a fluid at the block position is still a condition", () => {
    const result = parse(
      {
        SeagrassBlock: `
          class SeagrassBlock {
            protected boolean canSurvive(BlockState state, LevelReader level, BlockPos pos) {
              FluidState fluidState = level.getFluidState(pos);
              return fluidState.is(FluidTags.WATER) && fluidState.isFull();
            }
          }`,
      },
      "SeagrassBlock",
    );

    expect(result.conditions).toEqual([[term(null, "water")]]);
  });

  test("untrackable control flow is marked complex", () => {
    const result = parse(
      {
        WeirdBlock: `
          class WeirdBlock {
            protected boolean canSurvive(BlockState state, LevelReader level, BlockPos pos) {
              if (state.getValue(AGE) > 3) {
                return true;
              }
              return false;
            }
          }`,
      },
      "WeirdBlock",
    );

    expect(result.conditions).toBeNull();
    expect(result.complex).toBe(true);
  });
});

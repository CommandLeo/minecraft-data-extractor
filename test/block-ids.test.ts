import { describe, expect, test } from "bun:test";

import { parseBlockIdConstants } from "#features/blocks/parsers/block-id-constants";
import { parseBlockFieldIds } from "#features/blocks/parsers/block-ids";

const itemIdsSource = `
class BlockItemIds {
  public static final BlockItemId OAK_PLANKS = BlockItemId.create("oak_planks", "oak_planks");
  public static final BlockItemId GLOW_BERRY_CROP = BlockItemId.create("cave_vines", "glow_berries");
  public static final BlockItemId WHEAT_CROP = BlockItemId.create("wheat", "wheat_seeds");
  public static final BlockItemId MELON_CROP = BlockItemId.create("melon_stem", "melon_seeds");
  public static final BlockItemId BARRIER = BlockItemId.create("barrier");
  public static final ColorCollection<BlockItemId> WOOL = createSimpleColored("wool");
  public static final WeatheringCopperCollection<BlockItemId> COPPER_BARS = createSimpleCopper("copper_bars");
  private static final ByState<String> COPPER_BLOCK_SPECIAL_NAMES = new ByState<>("copper_block", "copper", "copper", "copper");
  public static final WeatheringCopperCollection<BlockItemId> COPPER_BLOCK = WeatheringCopperCollection.prefixWithState(
      WeatheringCopperCollection.same(COPPER_BLOCK_SPECIAL_NAMES)
    ).map(BlockItemId::create);
}
`;

const blockIdsSource = `
class BlockIds {
  public static final ResourceKey<Block> CAVE_VINES_PLANT = create("cave_vines_plant");
  public static final ColorCollection<ResourceKey<Block>> DYED_CANDLE_CAKE = createSimpleColored("candle_cake");
}
`;

const blocksSource = `
class Blocks {
  public static final Block OAK_PLANKS = register(BlockItemIds.OAK_PLANKS, Block::new, Properties.of());
  public static final Block CAVE_VINES = register(BlockItemIds.GLOW_BERRY_CROP, Block::new, Properties.of());
  public static final Block WHEAT = register(BlockItemIds.WHEAT_CROP, Block::new, Properties.of());
  public static final Block CAVE_VINES_PLANT = register(BlockIds.CAVE_VINES_PLANT, Block::new, Properties.of());
  public static final Block BARRIER = register(BlockItemIds.BARRIER, Block::new, Properties.of());
}
`;

describe("block id constants", () => {
  test("reads the actual ids from both holder classes", () => {
    const constants = parseBlockIdConstants(itemIdsSource, blockIdsSource);

    expect(constants.itemIds.get("GLOW_BERRY_CROP")).toBe("cave_vines");
    expect(constants.itemIds.get("WHEAT_CROP")).toBe("wheat");
    expect(constants.itemIds.get("MELON_CROP")).toBe("melon_stem");
    expect(constants.itemIds.get("WOOL")).toBe("wool");
    expect(constants.itemIds.get("COPPER_BARS")).toBe("copper_bars");
    expect(constants.itemIds.get("COPPER_BLOCK")).toBe("copper_block");
    expect(constants.ids.get("CAVE_VINES_PLANT")).toBe("cave_vines_plant");
    expect(constants.ids.get("DYED_CANDLE_CAKE")).toBe("candle_cake");
  });

  test("reads a qualified ByState type", () => {
    const qualified = `
      class BlockItemIds {
        private static final WeatheringCopperCollection.ByState<String> COPPER_BLOCK_SPECIAL_NAMES = new WeatheringCopperCollection.ByState<>("copper_block", "copper", "copper", "copper");
        public static final WeatheringCopperCollection<BlockItemId> COPPER_BLOCK = WeatheringCopperCollection.prefixWithState(
            WeatheringCopperCollection.same(COPPER_BLOCK_SPECIAL_NAMES)
          ).map(BlockItemId::create);
      }
    `;

    expect(parseBlockIdConstants(qualified, blockIdsSource).itemIds.get("COPPER_BLOCK")).toBe("copper_block");
  });

  test("resolves Blocks fields through the constants", () => {
    const constants = parseBlockIdConstants(itemIdsSource, blockIdsSource);
    const fields = parseBlockFieldIds(blocksSource, constants);

    expect(fields.get("OAK_PLANKS")).toBe("oak_planks");
    expect(fields.get("CAVE_VINES")).toBe("cave_vines");
    expect(fields.get("WHEAT")).toBe("wheat");
    expect(fields.get("CAVE_VINES_PLANT")).toBe("cave_vines_plant");
    expect(fields.get("BARRIER")).toBe("barrier");
  });

  test("does not guess missing constants or missing id arguments", () => {
    const constants = parseBlockIdConstants(itemIdsSource, blockIdsSource);
    const missingConstant = `
      class Blocks {
        public static final Block MISSING = register(BlockItemIds.MISSING, Block::new);
      }
    `;
    const missingArgument = `
      class Blocks {
        public static final Block MISSING = register(Block::new);
      }
    `;

    expect(() => parseBlockFieldIds(missingConstant, constants)).toThrow("Missing block id constant");
    expect(() => parseBlockFieldIds(missingArgument, constants)).toThrow("has no block id constant");
  });
});

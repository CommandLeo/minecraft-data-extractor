import { describe, expect, test } from "bun:test";

import { parseBlockIdConstants } from "#features/blocks/parsers/block-id-constants";
import { parseFireOdds } from "#features/blocks/parsers/fire";

const fireSource = `
class FireBlock {
  private void setFlammable(Block block, int igniteOdds, int burnOdds) {
    this.igniteOdds.put(block, igniteOdds);
    this.burnOdds.put(block, burnOdds);
  }

  public static void bootStrap() {
    FireBlock fire = (FireBlock)Blocks.FIRE;
    fire.setFlammable(Blocks.OAK_PLANKS, 5, 20);
    fire.setFlammable(Blocks.CAVE_VINES, 15, 60);
    Blocks.WOOL.forEach(block -> fire.setFlammable(block, 30, 60));
  }
}
`;

const blocksSource = `
class Blocks {
  public static final Block OAK_PLANKS = register(BlockItemIds.OAK_PLANKS, Block::new, Properties.of());
  public static final Block CAVE_VINES = register(BlockItemIds.GLOW_BERRY_CROP, Block::new, Properties.of());
  public static final ColorCollection<Block> WOOL = ColorCollection.registerBlocks(BlockItemIds.WOOL, Block::new);
}
`;

const itemIdsSource = `
class BlockItemIds {
  public static final BlockItemId OAK_PLANKS = BlockItemId.create("oak_planks");
  public static final BlockItemId GLOW_BERRY_CROP = BlockItemId.create("cave_vines", "glow_berries");
  public static final ColorCollection<BlockItemId> WOOL = createSimpleColored("wool");
}
`;

const constants = parseBlockIdConstants(itemIdsSource, "");

describe("fire odds", () => {
  test("reads direct calls and expands color collections", () => {
    const odds = parseFireOdds(fireSource, blocksSource, ["white", "red"], constants);

    expect(odds.get("oak_planks")).toEqual({ igniteOdds: 5, burnOdds: 20 });
    expect(odds.get("cave_vines")).toEqual({ igniteOdds: 15, burnOdds: 60 });
    expect(odds.get("white_wool")).toEqual({ igniteOdds: 30, burnOdds: 60 });
    expect(odds.get("red_wool")).toEqual({ igniteOdds: 30, burnOdds: 60 });
    expect(odds.size).toBe(4);
  });

  test("returns no entries without a bootstrap method", () => {
    expect(parseFireOdds("class FireBlock {}", blocksSource, ["white"], constants).size).toBe(0);
  });
});

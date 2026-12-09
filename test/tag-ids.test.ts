import { describe, expect, test } from "bun:test";

import { parseTagIds } from "#features/shared/tag-ids";

const blockItemTagsSource = `
class BlockItemTags {
  public static final BlockItemTagId WOOL = BlockItemTagId.create("wool");
  public static final BlockItemTagId STONE_BRICKS = BlockItemTagId.create("stone_bricks");
}
`;

const blockTagsSource = `
class BlockTags {
  public static final TagKey<Block> WOOL = BlockItemTags.WOOL.block();
  public static final TagKey<Block> STONE_BRICKS = BlockItemTags.STONE_BRICKS.block();
  public static final TagKey<Block> MINEABLE_WITH_PICKAXE = create("mineable/pickaxe");
}
`;

const itemTagsSource = `
class ItemTags {
  public static final TagKey<Item> WOOL = BlockItemTags.WOOL.item();
  public static final TagKey<Item> DURABILITY_ENCHANTABLE = bind("enchantable/durability");
}
`;

describe("tag id constants", () => {
  test("resolves shared, direct and bind tag names", () => {
    const ids = parseTagIds(blockItemTagsSource, blockTagsSource, itemTagsSource);

    expect(ids.blocks.get("WOOL")).toBe("wool");
    expect(ids.blocks.get("STONE_BRICKS")).toBe("stone_bricks");
    expect(ids.blocks.get("MINEABLE_WITH_PICKAXE")).toBe("mineable/pickaxe");
    expect(ids.items.get("WOOL")).toBe("wool");
    expect(ids.items.get("DURABILITY_ENCHANTABLE")).toBe("enchantable/durability");
  });
});

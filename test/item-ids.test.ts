import { describe, expect, test } from "bun:test";

import { parseItemFieldIds, parseItemIdConstants } from "#features/items/parsers/item-id-constants";

const itemIdsSource = `
class ItemIds {
  public static final ResourceKey<Item> LAVA_BUCKET = create("lava_bucket");
  public static final ResourceKey<Item> CHICKEN_SPAWN_EGG = createSpawnEgg(EntityTypeIds.CHICKEN);
  public static final ResourceKey<Item> ANGLER_POTTERY_SHERD = createPotterySherd(DecoratedPotPatterns.ANGLER);
  public static final ResourceKey<Item> SENTRY_ARMOR_TRIM_SMITHING_TEMPLATE = createArmorTrimSmithingTemplate(TrimPatterns.SENTRY);
  public static final ResourceKey<Item> MUSIC_DISC_13 = createMusicDisc(JukeboxSongs.THIRTEEN);
}
`;

const blockItemIdsSource = `
class BlockItemIds {
  public static final BlockItemId WHEAT_CROP = BlockItemId.create("wheat", "wheat_seeds");
  public static final BlockItemId GLOW_BERRY_CROP = BlockItemId.create("cave_vines", "glow_berries");
  public static final BlockItemId SHORT_DRY_GRASS = BlockItemId.create("short_dry_grass");
  public static final BlockItemId DYED_TERRACOTTA = createSimpleColored("terracotta");
}
`;

const itemsSource = `
class Items {
  public static final Item DRY_SHORT_GRASS = registerBlock(BlockItemIds.SHORT_DRY_GRASS, Blocks.SHORT_DRY_GRASS);
  public static final Item WHEAT_SEEDS = registerItem(BlockItemIds.WHEAT_CROP, Properties.of());
  public static final ColorCollection<Item> DYED_TERRACOTTA = ColorCollection.registerBlockItems(BlockItemIds.DYED_TERRACOTTA, Blocks.DYED_TERRACOTTA, Items::registerBlock);
}
`;

const support = {
  entityIds: new Map([["CHICKEN", "chicken"]]),
  potteryIds: new Map([["ANGLER", "angler"]]),
  trimIds: new Map([["SENTRY", "sentry"]]),
  songIds: new Map([["THIRTEEN", "13"]]),
};

describe("item id constants", () => {
  test("reads direct and derived ItemIds factories", () => {
    const ids = parseItemIdConstants(itemIdsSource, blockItemIdsSource, support);

    expect(ids.items.get("LAVA_BUCKET")).toBe("lava_bucket");
    expect(ids.items.get("CHICKEN_SPAWN_EGG")).toBe("chicken_spawn_egg");
    expect(ids.items.get("ANGLER_POTTERY_SHERD")).toBe("angler_pottery_sherd");
    expect(ids.items.get("SENTRY_ARMOR_TRIM_SMITHING_TEMPLATE")).toBe("sentry_armor_trim_smithing_template");
    expect(ids.items.get("MUSIC_DISC_13")).toBe("music_disc_13");
    expect(ids.blockItems.get("WHEAT_CROP")).toBe("wheat_seeds");
    expect(ids.blockItems.get("GLOW_BERRY_CROP")).toBe("glow_berries");
    expect(ids.blockItems.get("DYED_TERRACOTTA")).toBe("terracotta");
  });

  test("reads qualified item types", () => {
    const ids = parseItemIdConstants(itemIdsSource, blockItemIdsSource, support);
    const fields = parseItemFieldIds(
      `
        class Items {
          public static final net.minecraft.world.item.Item DRY_SHORT_GRASS = registerBlock(BlockItemIds.SHORT_DRY_GRASS, Blocks.SHORT_DRY_GRASS);
          public static final ColorCollection<net.minecraft.world.item.Item> DYED_TERRACOTTA = ColorCollection.registerBlockItems(BlockItemIds.DYED_TERRACOTTA, Blocks.DYED_TERRACOTTA, Items::registerBlock);
        }
      `,
      ids,
    );

    expect(fields.get("DRY_SHORT_GRASS")).toBe("short_dry_grass");
    expect(fields.get("DYED_TERRACOTTA")).toBe("terracotta");
  });

  test("maps Items fields to the actual ids", () => {
    const ids = parseItemIdConstants(itemIdsSource, blockItemIdsSource, support);
    const fields = parseItemFieldIds(itemsSource, ids);

    expect(fields.get("DRY_SHORT_GRASS")).toBe("short_dry_grass");
    expect(fields.get("WHEAT_SEEDS")).toBe("wheat_seeds");
    expect(fields.get("DYED_TERRACOTTA")).toBe("terracotta");
  });
});

import type { FeatureModule } from "#core/pipeline/module";
import { invertTags, loadRawTags } from "#core/tags";

export interface BlockTagData {
  blockTagsMap: Map<string, string[]>;
  toolMap: Map<string, { tool?: string; tier?: string }>;
  tagIds: Set<string>;
}

const BLOCK_TAG_DIRECTORIES = ["data/minecraft/tags/block/", "data/minecraft/tags/blocks/"];

export const blockTagModule: FeatureModule<any> = {
  id: "shared.block-tags",
  group: "shared",
  properties: [],
  create(ctx) {
    const rawTags = loadRawTags(ctx.zip, BLOCK_TAG_DIRECTORIES);
    const blockTagsMap = invertTags(rawTags);
    const toolMap = new Map<string, { tool?: string; tier?: string }>();

    for (const [blockId, tags] of blockTagsMap) {
      let tool: string | undefined;
      if (tags.includes("minecraft:mineable/pickaxe")) tool = "pickaxe";
      else if (tags.includes("minecraft:mineable/axe")) tool = "axe";
      else if (tags.includes("minecraft:mineable/shovel")) tool = "shovel";
      else if (tags.includes("minecraft:mineable/hoe")) tool = "hoe";
      else if (tags.includes("minecraft:mineable/sword")) tool = "sword";

      let tier: string | undefined;
      if (tags.includes("minecraft:needs_netherite_tool")) tier = "netherite";
      else if (tags.includes("minecraft:needs_diamond_tool")) tier = "diamond";
      else if (tags.includes("minecraft:needs_iron_tool")) tier = "iron";
      else if (tags.includes("minecraft:needs_stone_tool")) tier = "stone";

      if (tool || tier) toolMap.set(blockId, { tool, tier });
    }

    const data: BlockTagData = { blockTagsMap, toolMap, tagIds: new Set(rawTags.keys()) };
    return { data };
  },
};

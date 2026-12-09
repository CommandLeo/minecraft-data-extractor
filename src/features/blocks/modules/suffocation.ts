import { parseJavaSource } from "#core/java";
import type { FeatureModule } from "#core/pipeline/module";
import { evaluateStatePredicate } from "#features/blocks/parsers/predicates";
import { mapConditional } from "#features/blocks/shapes/conditions";
import type { BlockModuleImpl } from "#features/blocks/types";
import type { BlockTagData } from "#features/shared/block-tags";
import type { BlockData } from "#types/block";

const SUFFOCATION_TAG = "minecraft:causes_suffocation";

export const suffocationModule: FeatureModule<BlockData> = {
  id: "block.suffocation",
  group: "block",
  properties: ["suffocating"],
  requires: ["shared.block-tags", "block.collision-shapes"],
  create(ctx) {
    const tags = ctx.data<BlockTagData>("shared.block-tags");
    const hasSuffocationTag = tags.tagIds.has(SUFFOCATION_TAG);
    const blocksSource = ctx.source("blocks");
    const blocksTree = blocksSource ? parseJavaSource(blocksSource) : undefined;
    const impl: BlockModuleImpl = {
      setters: {
        isSuffocating(props, { args }) {
          const value = evaluateStatePredicate(args[0], blocksTree);
          if (value !== undefined) props.suffocating = value;
        },
      },
      apply(row, _ctx, { candidate, props }) {
        if (!hasSuffocationTag && candidate.className === "ShulkerBoxBlock") {
          // 26.2 has no causes_suffocation tag; shulker boxes use their block-entity open state.
          row.suffocating = { "open=false": true, "open=true": false };
          return;
        }
        if (props.suffocating !== undefined) {
          row.suffocating = props.suffocating;
          return;
        }
        // Vanilla default: the tag gates suffocation, the full collision shape decides it per state.
        const tagged = (tags.blockTagsMap.get(`minecraft:${candidate.blockId}`) ?? []).includes(SUFFOCATION_TAG);
        row.suffocating = mapConditional<boolean>(row.fullCube ?? false, fullCube => tagged && fullCube);
      },
    };
    return impl;
  },
};

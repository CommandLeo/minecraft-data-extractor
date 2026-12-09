import type Parser from "tree-sitter";

import { fieldAccessOrText, findMethodDeclaration, parseJavaSource } from "#core/java";
import { UnsupportedFeature, type FeatureModule } from "#core/pipeline/module";
import type { BlockIdConstants } from "#features/blocks/parsers/block-id-constants";
import { createConstantResolver } from "#features/blocks/parsers/constants";
import type { BlockModuleImpl } from "#features/blocks/types";
import type { BlockData } from "#types/block";

import type { BlockRegistryData } from "./registry.ts";

export const pushModule: FeatureModule<BlockData> = {
  id: "block.push",
  group: "block",
  properties: ["pushReaction", "pushable", "sticky"],
  requires: ["block.destroy", "block.material", "block.class-traits", "block.registry"],
  classes: [
    {
      key: "pushReaction",
      names: ["net/minecraft/world/level/material/PushReaction"],
      optional: true,
    },
    {
      key: "pistonBaseBlock",
      names: ["net/minecraft/world/level/block/piston/PistonBaseBlock"],
    },
    {
      key: "pistonStructureResolver",
      names: ["net/minecraft/world/level/block/piston/PistonStructureResolver"],
    },
  ],
  create(ctx) {
    const constants = createConstantResolver({ PushReaction: ctx.source("pushReaction") });
    const blockIds = ctx.data<BlockRegistryData>("block.registry").blockIds;
    const pinnedBlocks = parsePinnedBlocks(ctx.source("pistonBaseBlock"), blockIds);
    const stickyBlocks = parseStickyBlocks(ctx.source("pistonStructureResolver"), blockIds);
    const impl: BlockModuleImpl = {
      initDefaults(props, parsed) {
        const value = parsed.get("pushReaction");
        const resolved =
          value?.kind === "enum" ? (constants.resolveField(value.object, value.field) ?? value.value) : null;
        props.pushReaction = resolved ?? "push_pull";
      },
      setters: {
        pushReaction(props, { args }) {
          const value = constants.resolve(args[0]) ?? fieldAccessOrText(args[0]);
          if (value) props.pushReaction = value;
        },
      },
      apply(row, _ctx, { candidate, props }) {
        row.pushReaction = props.pushReaction;
        const piston = candidate.className === "PistonBaseBlock";
        row.pushable = computePushable(
          props.destroyTime,
          props.pushReaction,
          row.hasBlockEntity ?? false,
          piston,
          candidate.blockId,
          pinnedBlocks,
        );
        row.sticky = computeSticky(
          props.destroyTime,
          props.pushReaction,
          row.hasBlockEntity ?? false,
          piston,
          candidate.blockId,
          stickyBlocks,
          pinnedBlocks,
        );
      },
    };
    return impl;
  },
};

/** Blocks that `PistonStructureResolver.isSticky` recognizes, resolved to block ids. */
export function parseStickyBlocks(source: string | undefined, ids: BlockIdConstants): Set<string> {
  if (!source) throw new UnsupportedFeature("PistonStructureResolver was not decompiled");
  const method = findMethodDeclaration(parseJavaSource(source), "isSticky");
  if (!method) throw new UnsupportedFeature("PistonStructureResolver has no isSticky method");
  const sticky = new Set<string>();
  addBlockIds(method.descendantsOfType("field_access"), ids, sticky);
  return sticky;
}

/**
 * Blocks that `PistonBaseBlock.isPushable` rejects before looking at the reaction.
 * 26.2 has this guard; 26.3+ sets the same blocks to IMMOVEABLE in Blocks.java, so the set is empty.
 */
export function parsePinnedBlocks(source: string | undefined, ids: BlockIdConstants): Set<string> {
  if (!source) throw new UnsupportedFeature("PistonBaseBlock was not decompiled");
  const method = findMethodDeclaration(parseJavaSource(source), "isPushable");
  if (!method) throw new UnsupportedFeature("PistonBaseBlock has no isPushable method");
  const pinned = new Set<string>();
  for (const conditional of method.descendantsOfType("if_statement")) {
    if (!returnsFalse(conditional.childForFieldName("consequence"))) continue;
    addBlockIds(conditional.childForFieldName("condition")?.descendantsOfType("field_access") ?? [], ids, pinned);
  }
  return pinned;
}

function addBlockIds(accesses: Parser.SyntaxNode[], ids: BlockIdConstants, target: Set<string>): void {
  for (const access of accesses) {
    if (access.childForFieldName("object")?.text !== "Blocks") continue;
    const field = access.childForFieldName("field")?.text;
    const id = field ? (ids.itemIds.get(field) ?? ids.ids.get(field)) : undefined;
    if (id) target.add(id);
  }
}

function returnsFalse(node: Parser.SyntaxNode | null): boolean {
  if (!node) return false;
  if (node.type === "return_statement") return node.namedChildren[0]?.type === "false";
  if (node.type !== "block") return false;
  const statements = node.namedChildren.filter(child => child.type !== "comment");
  const statement = statements[0];
  return (
    statements.length === 1 && statement?.type === "return_statement" && statement.namedChildren[0]?.type === "false"
  );
}

/** Old and new PushReaction constant names that mean the block cannot be moved. */
const NOT_PUSHABLE = new Set(["block", "destroy", "immoveable", "popped"]);
/** Reactions a sticky piston can pull; push-only and ignored blocks are not pulled. */
const PULLABLE_REACTIONS = new Set(["normal", "push_pull"]);

export function computePushable(
  destroyTime: number,
  pushReaction: string,
  hasBlockEntity: boolean,
  piston: boolean,
  blockId: string,
  pinnedBlocks: ReadonlySet<string>,
): boolean | Record<string, boolean> {
  if (piston) return { "extended=false": true, "extended=true": false };
  if (pinnedBlocks.has(blockId) || NOT_PUSHABLE.has(pushReaction)) return false;
  return destroyTime !== -1 && !hasBlockEntity;
}

/** Whether the default state can be pulled back by a sticky piston. */
export function computeSticky(
  destroyTime: number,
  pushReaction: string,
  hasBlockEntity: boolean,
  piston: boolean,
  blockId: string,
  stickyBlocks: ReadonlySet<string>,
  pinnedBlocks: ReadonlySet<string>,
): boolean | "partial" | Record<string, boolean> {
  if (pinnedBlocks.has(blockId)) return false;
  if (stickyBlocks.has(blockId)) return "partial";
  // An extended piston cannot be pulled; a retracted one can.
  if (piston) return { "extended=false": true, "extended=true": false };
  return destroyTime !== -1 && PULLABLE_REACTIONS.has(pushReaction) && !hasBlockEntity;
}

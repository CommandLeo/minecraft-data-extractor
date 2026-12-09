import { describe, expect, test } from "bun:test";

import {
  buildConnectionFields,
  computeConnectionFlags,
  type ConnectionTraits,
} from "#features/blocks/modules/connections";
import { parseBlockIdConstants } from "#features/blocks/parsers/block-id-constants";
import { parseConnectionExceptions } from "#features/blocks/parsers/connections";
import { block, box, hasFullFace } from "#features/blocks/shapes/shape";
import type { StateProperty, StateSchema } from "#features/blocks/shapes/state";

function traits(overrides: Partial<ConnectionTraits> = {}): ConnectionTraits {
  return {
    fullFace: false,
    fence: false,
    fenceGate: false,
    wall: false,
    pane: false,
    exception: false,
    ...overrides,
  };
}

describe("block connections", () => {
  test("a full support face attaches to fences, walls and panes", () => {
    expect(computeConnectionFlags(traits({ fullFace: true }))).toEqual({
      fenceAttachable: true,
      wallAttachable: true,
      paneAttachable: true,
    });
  });

  test("walls and panes cross-connect but fences do not attach to them", () => {
    expect(computeConnectionFlags(traits({ wall: true }))).toEqual({
      fenceAttachable: false,
      wallAttachable: true,
      paneAttachable: true,
    });
    expect(computeConnectionFlags(traits({ pane: true }))).toEqual({
      fenceAttachable: false,
      wallAttachable: true,
      paneAttachable: true,
    });
    expect(computeConnectionFlags(traits({ fence: true }))).toEqual({
      fenceAttachable: true,
      wallAttachable: false,
      paneAttachable: false,
    });
  });

  test("fence gates attach to fences and walls but not panes", () => {
    expect(computeConnectionFlags(traits({ fenceGate: true }))).toEqual({
      fenceAttachable: true,
      wallAttachable: true,
      paneAttachable: false,
    });
  });

  test("connection exceptions ignore a full support face", () => {
    expect(computeConnectionFlags(traits({ fullFace: true, exception: true }))).toEqual({
      fenceAttachable: false,
      wallAttachable: false,
      paneAttachable: false,
    });
  });
});

describe("connection exceptions", () => {
  test("reads class, block and tag checks from Block.isExceptionForConnection", () => {
    const blockSource = `
      class Block {
        public static boolean isExceptionForConnection(final BlockState state) {
          return state.getBlock() instanceof LeavesBlock
            || state.is(Blocks.BARRIER)
            || state.is(Blocks.WHEAT)
            || state.is(BlockTags.SHULKER_BOXES);
        }
      }
    `;
    const blocksSource = `
      class Blocks {
        public static final Block BARRIER = register(BlockItemIds.BARRIER, Block::new, Properties.of());
        public static final Block WHEAT = register(BlockItemIds.WHEAT_CROP, Block::new, Properties.of());
      }
    `;
    const itemIdsSource = `
      class BlockItemIds {
        public static final BlockItemId BARRIER = BlockItemId.create("barrier");
        public static final BlockItemId WHEAT_CROP = BlockItemId.create("wheat", "wheat_seeds");
      }
    `;

    const constants = parseBlockIdConstants(itemIdsSource, "");
    const tagIds = new Map([["SHULKER_BOXES", "shulker_boxes"]]);
    expect(parseConnectionExceptions(blockSource, blocksSource, constants, tagIds)).toEqual({
      classes: ["LeavesBlock"],
      blocks: ["barrier", "wheat"],
      tags: ["minecraft:shulker_boxes"],
    });
  });
});

describe("full face detection", () => {
  test("a full block has every face", () => {
    expect(hasFullFace(block(), "north")).toBe(true);
    expect(hasFullFace(block(), "east")).toBe(true);
    expect(hasFullFace(block(), "south")).toBe(true);
    expect(hasFullFace(block(), "west")).toBe(true);
  });

  test("a face only counts when it reaches the block boundary", () => {
    const door = box(0, 0, 0, 3, 16, 16);
    expect(hasFullFace(door, "west")).toBe(true);
    expect(hasFullFace(door, "east")).toBe(false);
  });

  test("multiple boxes can cover one face", () => {
    const split = { boxes: [...box(0, 0, 0, 8, 16, 4).boxes, ...box(8, 0, 0, 16, 16, 4).boxes] };
    const gap = { boxes: [...box(0, 0, 0, 7, 16, 4).boxes, ...box(8, 0, 0, 16, 16, 4).boxes] };
    expect(hasFullFace(split, "north")).toBe(true);
    expect(hasFullFace(gap, "north")).toBe(false);
  });
});

describe("connection flags per state", () => {
  const TYPE: StateProperty = { name: "type", kind: "enum", values: ["bottom", "double"] };
  const schema: StateSchema = {
    properties: [TYPE],
    byField: new Map([["TYPE", TYPE]]),
    defaults: new Map([["type", "bottom"]]),
    ignored: new Set(),
  };

  test("keeps only the states whose support face changes", () => {
    const bottom = computeConnectionFlags(traits());
    const double = computeConnectionFlags(traits({ fullFace: true }));
    expect(
      buildConnectionFields(schema, [
        { state: { values: new Map([["type", "bottom"]]) }, flags: bottom },
        { state: { values: new Map([["type", "double"]]) }, flags: double },
      ]),
    ).toEqual({
      fenceAttachable: { "type=bottom": false, "type=double": true },
      wallAttachable: { "type=bottom": false, "type=double": true },
      paneAttachable: { "type=bottom": false, "type=double": true },
    });
  });
});

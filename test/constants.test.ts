import { describe, expect, test } from "bun:test";

import { createConstantResolver } from "#features/blocks/parsers/constants";

describe("constant resolution", () => {
  test("follows aliases to enum serialized names", () => {
    const constants = createConstantResolver({
      NoteBlock: `class NoteBlock {
        public static final NoteBlockInstrument DEFAULT_INSTRUMENT = NoteBlockInstrument.HARP;
      }`,
      NoteBlockInstrument: `enum NoteBlockInstrument {
        HARP("harp", A),
        ZOMBIE("zombie", B);
      }`,
    });

    expect(constants.resolveField("NoteBlock", "DEFAULT_INSTRUMENT")).toBe("harp");
    expect(constants.resolveField("NoteBlockInstrument", "ZOMBIE")).toBe("zombie");
  });

  test("reads resource keys and falls back to field names", () => {
    const constants = createConstantResolver({
      BlockSoundSets: `class BlockSoundSets {
        static final ResourceKey<BlockSoundSet> WOOD = key("wood");
      }`,
      SoundType: `class SoundType {
        static final SoundType AMETHYST = new SoundType();
      }`,
    });

    expect(constants.resolveField("BlockSoundSets", "WOOD")).toBe("wood");
    expect(constants.resolveField("SoundType", "AMETHYST")).toBe("amethyst");
  });
});

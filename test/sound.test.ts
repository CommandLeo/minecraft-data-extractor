import { describe, expect, test } from "bun:test";

import { parseStateSoundType } from "#features/blocks/modules/sound";
import { createConstantResolver } from "#features/blocks/parsers/constants";
import { parseSoundTypes } from "#features/blocks/parsers/sound";
import type { StateSchema } from "#features/blocks/shapes/state";

const SOUND_TYPES = `
class SoundType {
  static final SoundType WOOD = new SoundType();
  static final SoundType IRON = new SoundType();
  static final SoundType CHERRY_WOOD = new SoundType();
  static final SoundType CHERRY_WOOD_HANGING_SIGN = new SoundType();
}
`;

const BLOCK_SETS_263 = `
record BlockSetType(String name, boolean a, boolean b, boolean c, X d, SoundType soundType, E e, E f) {
  static final BlockSetType OAK = register(new BlockSetType("oak"));
  static final BlockSetType IRON = register(
    new BlockSetType("iron", false, false, false, X, SoundType.IRON, a, b)
  );

  public BlockSetType(String name) {
    this(name, true, true, true, X, SoundType.WOOD, a, b);
  }
}
`;

const WOOD_TYPES_263 = `
record WoodType(String name, BlockSetType setType, SoundType soundType, SoundType hangingSignSoundType, E a, E b) {
  static final WoodType OAK = register(new WoodType("oak", BlockSetType.OAK));
  static final WoodType CHERRY = register(
    new WoodType("cherry", BlockSetType.CHERRY, SoundType.CHERRY_WOOD, SoundType.CHERRY_WOOD_HANGING_SIGN, a, b)
  );

  public WoodType(String name, BlockSetType setType) {
    this(name, setType, SoundType.WOOD, SoundType.HANGING_SIGN, a, b);
  }
}
`;

const BLOCK_SOUND_SETS = `
class BlockSoundSets {
  static final ResourceKey<BlockSoundSet> WOOD = key("wood");
  static final ResourceKey<BlockSoundSet> IRON = key("iron");
  static final ResourceKey<BlockSoundSet> CHERRY_WOOD = key("cherry_wood");
  static final ResourceKey<BlockSoundSet> CHERRY_WOOD_HANGING_SIGN = key("cherry_wood_hanging_sign");
}
`;

const BLOCK_SETS_264 = `
record BlockSetType(boolean a, boolean b, boolean c, X d, ResourceKey<BlockSoundSet> blockSoundSet, E e, E f) {
  static final BlockSetType DEFAULT_WOOD = register(
    new BlockSetType(true, true, true, X, BlockSoundSets.WOOD, a, b)
  );
  static final BlockSetType IRON = register(
    new BlockSetType(false, false, false, X, BlockSoundSets.IRON, a, b)
  );
}
`;

const WOOD_TYPES_264 = `
record WoodType(String name, BlockSetType setType, ResourceKey<BlockSoundSet> blockSoundSet, ResourceKey<BlockSoundSet> hangingSignSoundSet, E a, E b) {
  static final WoodType OAK = register(new WoodType("oak", BlockSetType.DEFAULT_WOOD));
  static final WoodType CHERRY = register(
    new WoodType("cherry", BlockSetType.DEFAULT_WOOD, BlockSoundSets.CHERRY_WOOD, BlockSoundSets.CHERRY_WOOD_HANGING_SIGN, a, b)
  );

  public WoodType(String name, BlockSetType setType) {
    this(name, setType, BlockSoundSets.WOOD, BlockSoundSets.HANGING_SIGN, a, b);
  }
}
`;

describe("sound type parsing", () => {
  test("reads SoundType constructors instead of a fixed map", () => {
    const constants = createConstantResolver({ SoundType: SOUND_TYPES });
    const sounds = parseSoundTypes(BLOCK_SETS_263, WOOD_TYPES_263, constants);
    expect(sounds.get("OAK")).toBe("wood");
    expect(sounds.get("IRON")).toBe("iron");
    expect(sounds.get("CHERRY")).toBe("cherry_wood");
  });

  test("reads block sound set keys and their constructor defaults", () => {
    const constants = createConstantResolver({ BlockSoundSets: BLOCK_SOUND_SETS });
    const sounds = parseSoundTypes(BLOCK_SETS_264, WOOD_TYPES_264, constants);
    expect(sounds.get("DEFAULT_WOOD")).toBe("wood");
    expect(sounds.get("IRON")).toBe("iron");
    expect(sounds.get("OAK")).toBe("wood");
    expect(sounds.get("CHERRY")).toBe("cherry_wood");
  });
});

describe("state sound types", () => {
  const CRACKED = { name: "cracked", kind: "boolean" as const, values: ["false", "true"] };
  const schema: StateSchema = {
    properties: [CRACKED],
    byField: new Map([["CRACKED", CRACKED]]),
    defaults: new Map([["cracked", "false"]]),
    ignored: new Set(),
  };
  const source = `
    class DecoratedPotBlock {
      protected SoundType getSoundType(final BlockState state) {
        return state.getValue(CRACKED) ? SoundType.DECORATED_POT_CRACKED : SoundType.DECORATED_POT;
      }
    }
  `;

  test("reads a ternary on a block-state property", () => {
    const constants = createConstantResolver({ SoundType: SOUND_TYPES });
    expect(parseStateSoundType(source, schema, constants)).toEqual({
      "cracked=false": "decorated_pot",
      "cracked=true": "decorated_pot_cracked",
    });
  });

  test("leaves unsupported methods to the builder sound", () => {
    const constants = createConstantResolver({ SoundType: SOUND_TYPES });
    expect(
      parseStateSoundType(
        `class OtherBlock { protected SoundType getSoundType(final BlockState state) { return switch (state.getValue(CRACKED)) { case true -> SoundType.WOOD; default -> SoundType.IRON; }; } }`,
        schema,
        constants,
      ),
    ).toBeNull();
  });
});

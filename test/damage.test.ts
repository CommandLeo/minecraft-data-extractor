import { describe, expect, test } from "bun:test";

import type { JavaClassHeader } from "#core/classfile";
import {
  damageTypeName,
  parseDamageCall,
  parseDamageCalls,
  parseDamageCondition,
  parseDamageMethodReference,
  resolveFieldAmount,
} from "#features/blocks/parsers/contact-damage";
import { parseLiquidFluids } from "#features/blocks/parsers/liquid";
import type { ClassSources, StateProperty, StateSchema } from "#features/blocks/shapes/state";

const CACTUS = `class CactusBlock {
  protected void entityInside(BlockState state, Level level, BlockPos pos, Entity entity, InsideBlockEffectApplier applier, boolean precise) {
    entity.hurt(level.damageSources().cactus(), 1.0F);
  }
}`;

const CAMPFIRE = `class CampfireBlock {
  protected void entityInside(BlockState state, Level level, BlockPos pos, Entity entity, InsideBlockEffectApplier applier, boolean precise) {
    if ((Boolean)state.getValue(LIT) && entity instanceof LivingEntity) {
      entity.hurt(level.damageSources().campfire(), this.fireDamage);
    }
  }
}`;

const BASE_FIRE = `class BaseFireBlock {
  protected void entityInside(BlockState state, Level level, BlockPos pos, Entity entity, InsideBlockEffectApplier applier, boolean precise) {
    applier.runAfter(InsideBlockEffectType.FIRE_IGNITE, e -> e.hurt(e.level().damageSources().inFire(), this.fireDamage));
  }
}`;

const SWEET_BERRY = `class SweetBerryBushBlock {
  protected void entityInside(BlockState state, Level level, BlockPos pos, Entity entity, InsideBlockEffectApplier applier, boolean precise) {
    if ((Integer)state.getValue(AGE) != 0) {
      entity.hurtServer(serverLevel, level.damageSources().sweetBerryBush(), 1.0F);
    }
  }
}`;

const MAGMA = `class MagmaBlock {
  public void stepOn(Level level, BlockPos pos, BlockState onState, Entity entity) {
    if (!entity.isSteppingCarefully() && entity instanceof LivingEntity) {
      entity.hurt(level.damageSources().hotFloor(), 1.0F);
    }
  }
}`;

const LAVA_CAULDRON = `class LavaCauldronBlock {
  static final MapCodec<LavaCauldronBlock> CODEC = simpleCodec(LavaCauldronBlock::new);
  protected void entityInside(BlockState state, Level level, BlockPos pos, Entity entity, InsideBlockEffectApplier applier, boolean precise) {
    applier.runAfter(InsideBlockEffectType.LAVA_IGNITE, Entity::lavaHurt);
  }
}`;

const ENTITY = `class Entity {
  public void lavaHurt() {
    if (!this.fireImmune()) {
      this.hurtServer(serverLevel, this.damageSources().lava(), 4.0F);
    }
  }
}`;

const BLOCKS = `class Blocks {
  static final Block WATER = register(BlockIds.WATER, p -> new LiquidBlock(Fluids.WATER, p), Properties.of());
  static final Block LAVA = register(BlockIds.LAVA, p -> new LiquidBlock(Fluids.LAVA, p), Properties.of());
  static final Block CAMPFIRE = register(BlockItemIds.CAMPFIRE, p -> new CampfireBlock(true, 1, p), Properties.of());
  static final Block SOUL_CAMPFIRE = register(BlockItemIds.SOUL_CAMPFIRE, p -> new CampfireBlock(false, 2, p), Properties.of());
}`;

const FIRE = `class FireBlock extends BaseFireBlock { FireBlock(Properties p) { super(p, 1.0F); } }`;
const SOUL_FIRE = `class SoulFireBlock extends BaseFireBlock { SoulFireBlock(Properties p) { super(p, 2.0F); } }`;
const BASE_FIRE_CLASS = `class BaseFireBlock {
  private final float fireDamage;
  BaseFireBlock(Properties p, float fireDamage) { this.fireDamage = fireDamage; }
}`;
const CAMPFIRE_CLASS = `class CampfireBlock {
  private final int fireDamage;
  CampfireBlock(boolean particles, int fireDamage, Properties p) { this.fireDamage = fireDamage; }
}`;

function stateProperty(name: string, values: string[]): StateProperty {
  return { name, kind: "integer", values };
}

function schema(properties: StateProperty[], fields: Record<string, StateProperty>): StateSchema {
  return {
    properties,
    byField: new Map(Object.entries(fields)),
    defaults: new Map(),
    ignored: new Set(),
  };
}

function classSources(sources: Record<string, string>, supers: Record<string, string | null> = {}): ClassSources {
  return {
    source: name => sources[name],
    internalName: name => name,
    header: name =>
      ({
        superClass: supers[name] ?? null,
      }) as JavaClassHeader,
  };
}

describe("contact damage parsing", () => {
  test("reads the damage source, amount and amount field", () => {
    expect(parseDamageCall(CACTUS)).toMatchObject({ type: "cactus", amount: 1, amountField: null });
    expect(parseDamageCall(SWEET_BERRY)).toMatchObject({
      type: "sweet_berry_bush",
      amount: 1,
      amountField: null,
    });
    expect(parseDamageCall(MAGMA)).toMatchObject({ type: "hot_floor", amount: 1, amountField: null });
    expect(parseDamageCall(CAMPFIRE)).toMatchObject({ type: "campfire", amount: null, amountField: "fireDamage" });
    expect(parseDamageCall(BASE_FIRE)).toMatchObject({ type: "in_fire", amount: null, amountField: "fireDamage" });
  });

  test("finds damage calls and method references", () => {
    expect(parseDamageCalls(ENTITY).get("lavaHurt")).toMatchObject({ type: "lava", amount: 4 });
    expect(parseDamageMethodReference(LAVA_CAULDRON)).toEqual({ className: "Entity", methodName: "lavaHurt" });
  });

  test("reads state guards", () => {
    const lit = stateProperty("lit", ["true", "false"]);
    const age = stateProperty("age", ["0", "1", "2", "3"]);
    expect(parseDamageCondition(parseDamageCall(CAMPFIRE)!.node, schema([lit], { LIT: lit }))).toEqual({
      trueKeys: ["lit=true"],
      falseKeys: ["lit=false"],
    });
    expect(parseDamageCondition(parseDamageCall(SWEET_BERRY)!.node, schema([age], { AGE: age }))).toEqual({
      trueKeys: ["age=1", "age=2", "age=3"],
      falseKeys: ["age=0"],
    });
  });

  test("resolves constructor damage from the concrete class", () => {
    const sources = classSources(
      {
        FireBlock: FIRE,
        SoulFireBlock: SOUL_FIRE,
        BaseFireBlock: BASE_FIRE_CLASS,
        CampfireBlock: CAMPFIRE_CLASS,
      },
      {
        FireBlock: "BaseFireBlock",
        SoulFireBlock: "BaseFireBlock",
      },
    );
    expect(resolveFieldAmount("FireBlock", "fireDamage", "FIRE", BLOCKS, sources)).toBe(1);
    expect(resolveFieldAmount("SoulFireBlock", "fireDamage", "SOUL_FIRE", BLOCKS, sources)).toBe(2);
    expect(resolveFieldAmount("CampfireBlock", "fireDamage", "CAMPFIRE", BLOCKS, sources)).toBe(1);
    expect(resolveFieldAmount("CampfireBlock", "fireDamage", "SOUL_CAMPFIRE", BLOCKS, sources)).toBe(2);
  });

  test("reads liquid fluid fields and bare damage type names", () => {
    expect(parseLiquidFluids(BLOCKS)).toEqual(
      new Map([
        ["WATER", "water"],
        ["LAVA", "lava"],
      ]),
    );
    expect(damageTypeName("cactus")).toBe("cactus");
    expect(damageTypeName("hotFloor")).toBe("hot_floor");
    expect(damageTypeName("sweetBerryBush")).toBe("sweet_berry_bush");
    expect(damageTypeName("inFire")).toBe("in_fire");
  });

  test("returns null without a damage call", () => {
    expect(parseDamageCall(undefined)).toBeNull();
    expect(parseDamageCall("class AnvilBlock { }")).toBeNull();
  });
});

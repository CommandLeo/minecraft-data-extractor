import { describe, expect, test } from "bun:test";

import type { JavaClassHeader } from "#core/classfile";
import type { ModuleContext } from "#core/pipeline/module";
import { isReachableState } from "#features/blocks/modules/collision-shapes";
import { ShapeEvaluator } from "#features/blocks/shapes/evaluator";
import { buildCollisionFields } from "#features/blocks/shapes/genericize";
import type { Measurements } from "#features/blocks/shapes/measure";
import { box, empty, shapeUnion } from "#features/blocks/shapes/shape";
import type { BlockStateValues, ClassSources, StateSchema } from "#features/blocks/shapes/state";
import type { BlockCandidate } from "#features/blocks/types";

function makeSources(classes: Record<string, string>): ClassSources {
  const internalNames = new Map(Object.keys(classes).map(name => [name.split("/").pop()!, name]));
  return {
    source: name => classes[name],
    internalName: simpleName => internalNames.get(simpleName),
    header: (_name): JavaClassHeader | null => null,
  };
}

function schemaOf(properties: StateSchema["properties"]): StateSchema {
  return {
    properties,
    byField: new Map(properties.map(property => [property.name.toUpperCase(), property])),
    defaults: new Map(properties.map(property => [property.name, property.values[0]!])),
    ignored: new Set(),
  };
}

function collisionShape(
  name: string,
  source: string,
  context: Parameters<ShapeEvaluator["collisionShape"]>[3],
  state: BlockStateValues,
  schema: StateSchema,
) {
  const evaluator = new ShapeEvaluator({} as ModuleContext, makeSources({ [`test/${name}`]: source }));
  const candidate = {
    className: name,
    field: { descendantsOfType: () => [] },
  } as unknown as BlockCandidate;
  return evaluator.collisionShape(candidate, schema, state, context);
}

const SCAFFOLDING = `class ScaffoldBlock {
  protected VoxelShape getCollisionShape(BlockState state, BlockGetter level, BlockPos pos, CollisionContext context) {
    if (context.isPlacement()) return Shapes.empty();
    if (context.isAbove(Shapes.block(), pos, true) && !context.isDescending()) {
      return Shapes.or(Block.column(16.0, 14.0, 16.0), Block.box(0.0, 0.0, 0.0, 2.0, 16.0, 2.0));
    }
    return state.getValue(DISTANCE) != 0 && state.getValue(BOTTOM) && context.isAbove(Block.box(0.0, -16.0, 0.0, 16.0, 0.0, 16.0), pos, true)
      ? Block.column(16.0, 0.0, 2.0)
      : Shapes.empty();
  }
}`;

const POWDER_SNOW = `class PowderSnowBlock {
  protected VoxelShape getCollisionShape(BlockState state, BlockGetter level, BlockPos pos, CollisionContext context) {
    if (!context.isPlacement() && context instanceof EntityCollisionContext entityCollisionContext) {
      Entity entity = entityCollisionContext.getEntity();
      if (entity != null) {
        if (entity.fallDistance > 2.5) return Block.box(0.0, 0.0, 0.0, 16.0, 14.4, 16.0);
        boolean isFallingBlock = entity instanceof FallingBlockEntity;
        if (isFallingBlock || canEntityWalkOnPowderSnow(entity) && context.isAbove(Shapes.block(), pos, false) && !context.isDescending()) {
          return Block.box(0.0, 0.0, 0.0, 16.0, 16.0, 16.0);
        }
      }
    }
    return Shapes.empty();
  }

  public static boolean canEntityWalkOnPowderSnow(Entity entity) {
    if (entity.is(EntityTypeTags.POWDER_SNOW_WALKABLE_MOBS)) return true;
    return entity instanceof LivingEntity livingEntity ? livingEntity.getItemBySlot(EquipmentSlot.FEET).is(Items.LEATHER_BOOTS) : false;
  }
}`;

function scaffoldState(distance: string, bottom: string): BlockStateValues {
  return {
    values: new Map([
      ["distance", distance],
      ["bottom", bottom],
    ]),
  };
}

function scaffoldValues(bottom: string, distance: string): BlockStateValues {
  return {
    values: new Map([
      ["bottom", bottom],
      ["distance", distance],
    ]),
  };
}

function measurement(side: Measurements["side"]): Measurements {
  return {
    locational: false,
    outerSide: null,
    outerTop: null,
    outerBottom: null,
    side,
    top: null,
    bottom: null,
    bounds: null,
    fullCube: false,
    faces: { down: false, up: false, north: false, south: false, west: false, east: false },
  };
}

describe("context-keyed collision", () => {
  const scaffoldSchema = schemaOf([
    { name: "distance", kind: "integer", values: ["0", "1"], min: 0 },
    { name: "bottom", kind: "boolean", values: ["false", "true"] },
  ]);
  const stable = shapeUnion(box(0, 14, 0, 16, 16, 16), box(0, 0, 0, 2, 16, 2));

  test("scaffolding collides only from above when supported", () => {
    const state = scaffoldState("0", "false");
    expect(collisionShape("ScaffoldBlock", SCAFFOLDING, "above", state, scaffoldSchema)).toEqual(stable);
    expect(collisionShape("ScaffoldBlock", SCAFFOLDING, "level", state, scaffoldSchema)).toEqual(empty());
    expect(collisionShape("ScaffoldBlock", SCAFFOLDING, "below", state, scaffoldSchema)).toEqual(empty());
    expect(collisionShape("ScaffoldBlock", SCAFFOLDING, "placement", state, scaffoldSchema)).toEqual(empty());
  });

  test("scaffolding adds a bottom plate at level when unsupported", () => {
    const state = scaffoldState("1", "true");
    expect(collisionShape("ScaffoldBlock", SCAFFOLDING, "above", state, scaffoldSchema)).toEqual(stable);
    expect(collisionShape("ScaffoldBlock", SCAFFOLDING, "level", state, scaffoldSchema)).toEqual(
      box(0, 0, 0, 16, 2, 16),
    );
    expect(collisionShape("ScaffoldBlock", SCAFFOLDING, "below", state, scaffoldSchema)).toEqual(empty());
  });

  test("powder snow collides for boots, walkable mobs, falling blocks and falling entities", () => {
    const schema = schemaOf([]);
    const state = { values: new Map<string, string>() };
    expect(collisionShape("PowderSnowBlock", POWDER_SNOW, "above", state, schema)).toEqual(empty());
    expect(collisionShape("PowderSnowBlock", POWDER_SNOW, "above_leather_boots", state, schema)).toEqual(
      box(0, 0, 0, 16, 16, 16),
    );
    expect(collisionShape("PowderSnowBlock", POWDER_SNOW, "above_walkable_mob", state, schema)).toEqual(
      box(0, 0, 0, 16, 16, 16),
    );
    expect(collisionShape("PowderSnowBlock", POWDER_SNOW, "above_falling_block", state, schema)).toEqual(
      box(0, 0, 0, 16, 16, 16),
    );
    expect(collisionShape("PowderSnowBlock", POWDER_SNOW, "falling", state, schema)).toEqual(
      box(0, 0, 0, 16, 14.4, 16),
    );
  });

  test("drops scaffolding states that vanilla never produces", () => {
    expect(isReachableState("scaffolding", scaffoldValues("true", "0"))).toBe(false);
    expect(isReachableState("scaffolding", scaffoldValues("true", "1"))).toBe(true);
    expect(isReachableState("oak_log", scaffoldValues("true", "0"))).toBe(true);
  });

  test("builds context conditions only when values differ", () => {
    const schema = schemaOf([]);
    const state = { values: new Map<string, string>() };
    const byContext = buildCollisionFields(schema, [
      { state, measure: measurement([0, 16]), context: "above" },
      { state, measure: measurement(null), context: "below" },
    ]);
    expect(byContext.collisionSide).toEqual({ "context=above": [0, 16], "context=below": null });
    expect(byContext.hasCollision).toEqual({ "context=above": true, "context=below": false });
    const uniform = buildCollisionFields(schema, [
      { state, measure: measurement([0, 16]), context: "above" },
      { state, measure: measurement([0, 16]), context: "level" },
    ]);
    expect(uniform.collisionSide).toEqual([0, 16]);
    expect(uniform.hasCollision).toBe(true);
  });
});

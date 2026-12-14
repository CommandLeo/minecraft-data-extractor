import { describe, expect, test } from "bun:test";

import type { JavaClassHeader } from "#core/classfile";
import { getJavaParser } from "#core/java";
import { configureLog } from "#core/log";
import type { ModuleContext } from "#core/pipeline/module";
import { ShapeEvaluator, UnsupportedShape } from "#features/blocks/shapes/evaluator";
import { box } from "#features/blocks/shapes/shape";
import type { BlockStateValues, ClassSources, StateSchema } from "#features/blocks/shapes/state";
import type { BlockCandidate } from "#features/blocks/types";

const schema: StateSchema = {
  properties: [],
  byField: new Map(),
  defaults: new Map(),
  ignored: new Set(),
};
const state: BlockStateValues = { values: new Map() };
const shape8 = box(0, 0, 0, 8, 8, 8);

function makeSources(classes: Record<string, string>, headers: Record<string, JavaClassHeader> = {}): ClassSources {
  const internalNames = new Map(Object.keys(classes).map(name => [name.split("/").pop()!, name]));
  for (const name of Object.keys(headers)) internalNames.set(name.split("/").pop()!, name);
  return {
    source: name => classes[name],
    internalName: simpleName => internalNames.get(simpleName),
    header: name => headers[name] ?? null,
  };
}

function shapeFrom(
  sources: ClassSources,
  name: string,
  method = "getShape",
  field: unknown = { descendantsOfType: () => [] },
) {
  const evaluator = new ShapeEvaluator({} as ModuleContext, sources);
  const candidate = { className: name, field } as unknown as BlockCandidate;
  return evaluator.shape(candidate, schema, state, method);
}

function shapeOf(name: string, source: string, sources = makeSources({ [`test/${name}`]: source })) {
  return shapeFrom(sources, name);
}

function getShape(body: string, fields = ""): string {
  return `class TestBlock {
    ${fields}
    protected VoxelShape getShape(BlockState state, BlockGetter level, BlockPos pos, CollisionContext context) {
      ${body}
    }
  }`;
}

describe("shape evaluator initializers", () => {
  test("copies the map passed to a Map constructor", () => {
    expect(
      shapeOf(
        "EnumMapBlock",
        getShape(
          'return (VoxelShape)SHAPE.get("value");',
          'private static final Map<String, Object> SHAPE = new EnumMap(Map.of("value", Block.box(0.0, 0.0, 0.0, 8.0, 8.0, 8.0)));',
        ),
      ),
    ).toEqual(shape8);
  });

  test("honors the center passed to Shapes.rotateAll", () => {
    expect(
      shapeOf(
        "RotateAllCenterBlock",
        getShape(
          'return (VoxelShape)SHAPES.get("down");',
          "private static final Map<String, Object> SHAPES = Shapes.rotateAll(Block.boxZ(4.0, 4.0, 8.0, 0.0, 8.0), new Vec3(8.0, 6.0, 8.0).scale(0.0625));",
        ),
      ),
    ).toEqual(box(6, -2, 6, 10, 6, 10));
  });

  test("unions a varargs array literal passed to Shapes.or", () => {
    expect(
      shapeOf(
        "ArrayOrBlock",
        getShape(
          "return SHAPE;",
          "private static final VoxelShape SHAPE = Shapes.or(Block.box(0.0, 0.0, 0.0, 8.0, 8.0, 8.0), new VoxelShape[]{Block.box(8.0, 8.0, 8.0, 16.0, 16.0, 16.0)});",
        ),
      ),
    ).toEqual({
      boxes: [
        { minX: 0, minY: 0, minZ: 0, maxX: 8, maxY: 8, maxZ: 8 },
        { minX: 8, minY: 8, minZ: 8, maxX: 16, maxY: 16, maxZ: 16 },
      ],
    });
  });

  test("handles Map.ofEntries", () => {
    expect(
      shapeOf(
        "MapEntriesBlock",
        getShape(
          'return (VoxelShape)SHAPE.get("value");',
          'private static final Map<String, Object> SHAPE = Map.ofEntries(Map.entry("value", Block.box(0.0, 0.0, 0.0, 8.0, 8.0, 8.0)));',
        ),
      ),
    ).toEqual(shape8);
  });

  test("treats Guava identity maps as plain maps", () => {
    expect(
      shapeOf(
        "IdentityMapBlock",
        getShape(
          'return (VoxelShape)SHAPES.get("value");',
          'private static final Map<String, Object> SHAPES = Maps.newIdentityHashMap(); static { SHAPES.put("value", Block.box(0.0, 0.0, 0.0, 8.0, 8.0, 8.0)); }',
        ),
      ),
    ).toEqual(shape8);
  });

  test("handles Map.stream().collect(Collectors.toMap(...))", () => {
    expect(
      shapeOf(
        "RotationShapeBlock",
        getShape(
          "return (VoxelShape)SHAPES.get(8);",
          `private static final Map<Integer, Object> SHAPES = Shapes.rotateHorizontal(Block.column(14.0, 2.0, 0.0, 10.0))
            .entrySet()
            .stream()
            .collect(Collectors.toMap(e -> RotationSegment.convertToSegment((Direction)e.getKey()), Entry::getValue));`,
        ),
      ),
    ).toEqual(box(1, 0, 7, 15, 10, 9));
  });

  test("handles List.copyOf", () => {
    expect(
      shapeOf(
        "ListCopyBlock",
        getShape(
          "return (VoxelShape)SHAPES.get(0);",
          "private static final List<Object> SHAPES = List.copyOf(List.of(Block.box(0.0, 0.0, 0.0, 8.0, 8.0, 8.0)));",
        ),
      ),
    ).toEqual(shape8);
  });

  test("handles the two-argument Util.make and map.put", () => {
    expect(
      shapeOf(
        "UtilMakeBlock",
        getShape(
          'return (VoxelShape)SHAPE.get("value");',
          'private static final Map<String, Object> SHAPE = Util.make(new HashMap(), map -> { map.put("value", Block.box(0.0, 0.0, 0.0, 8.0, 8.0, 8.0)); return map; });',
        ),
      ),
    ).toEqual(shape8);
  });

  test("runs static initializer blocks after field initializers", () => {
    expect(
      shapeOf(
        "StaticBlockBlock",
        getShape(
          "return SHAPES[0];",
          "private static final VoxelShape[] SHAPES = new VoxelShape[1]; static { SHAPES[0] = Block.box(0.0, 0.0, 0.0, 8.0, 8.0, 8.0); }",
        ),
      ),
    ).toEqual(shape8);
  });

  test("evaluates classic switch statements", () => {
    expect(
      shapeOf(
        "ClassicSwitchBlock",
        getShape(
          "switch (1) { case 1: return Block.box(0.0, 0.0, 0.0, 8.0, 8.0, 8.0); default: return Shapes.empty(); }",
        ),
      ),
    ).toEqual(shape8);
  });

  test("rejects unsupported statements instead of skipping them", () => {
    expect(() =>
      shapeOf("WhileBlock", getShape("while (true) { return Block.box(0.0, 0.0, 0.0, 8.0, 8.0, 8.0); }")),
    ).toThrow(UnsupportedShape);
  });

  test("evaluates inherited collision through state.getShape", () => {
    const sources = makeSources({
      "test/BaseBlock": `class BaseBlock {
        protected VoxelShape getCollisionShape(BlockState state, BlockGetter level, BlockPos pos, CollisionContext context) {
          return state.getShape(level, pos);
        }
        protected VoxelShape getShape(BlockState state, BlockGetter level, BlockPos pos, CollisionContext context) {
          return Block.box(0.0, 0.0, 0.0, 8.0, 8.0, 8.0);
        }
      }`,
      "test/CollisionBlock": "class CollisionBlock extends BaseBlock {}",
    });
    expect(shapeFrom(sources, "CollisionBlock", "getCollisionShape")).toEqual(shape8);
  });

  test("binds constructor parameters when evaluating super arguments", () => {
    const sources = makeSources({
      "test/ParamBase": `class ParamBase {
        private final float size;
        protected ParamBase(float size) {
          this.size = size;
        }
        protected VoxelShape getShape(BlockState state, BlockGetter level, BlockPos pos, CollisionContext context) {
          return Block.box(0.0, 0.0, 0.0, size, size, size);
        }
      }`,
      "test/ParamBlock": `class ParamBlock extends ParamBase {
        protected ParamBlock(float size) {
          super(size);
        }
      }`,
    });
    const tree = getJavaParser().parse("class Holder { Object value = new ParamBlock(8.0F); }");
    const creation = tree.rootNode.descendantsOfType("object_creation_expression")[0]!;
    const field = {
      descendantsOfType: (type: string) => (type === "object_creation_expression" ? [creation] : []),
    };
    expect(shapeFrom(sources, "ParamBlock", "getShape", field)).toEqual(shape8);
  });

  test("warns when a declared shape method has no source", () => {
    const name = "MissingShapeBlock";
    const internal = `test/${name}`;
    const sources = makeSources(
      {},
      {
        [internal]: {
          thisClass: internal,
          superClass: null,
          interfaces: [],
          methodNames: new Set(["getShape"]),
          fields: [],
          blockFieldRefs: [],
          blockTagRefs: [],
        },
      },
    );
    configureLog({ mode: "text" });
    const errors: string[] = [];
    const original = console.error;
    console.error = (...args: unknown[]) => errors.push(args.join(" "));
    try {
      expect(shapeOf(name, "", sources)).toEqual(box(0, 0, 0, 16, 16, 16));
    } finally {
      console.error = original;
    }
    expect(errors.some(message => message.includes(`${name} declares getShape`))).toBe(true);
  });
});

describe("shape evaluator state reads", () => {
  test("records the state properties a shape reads", () => {
    const name = "ReadsPropertyBlock";
    const sources = makeSources({
      [`test/${name}`]: `class ${name} {
        protected VoxelShape getShape(BlockState state, BlockGetter level, BlockPos pos, CollisionContext context) {
          return state.getValue(UP) ? Shapes.block() : Shapes.empty();
        }
      }`,
    });
    const up = { name: "up", kind: "boolean" as const, values: ["true", "false"] };
    const readSchema: StateSchema = {
      properties: [up],
      byField: new Map([["UP", up]]),
      defaults: new Map([["up", "true"]]),
      ignored: new Set(),
    };
    const evaluator = new ShapeEvaluator({} as ModuleContext, sources);
    const candidate = { className: name, field: { descendantsOfType: () => [] } } as unknown as BlockCandidate;
    evaluator.shape(candidate, readSchema, { values: new Map([["up", "true"]]) }, "getShape");
    expect([...evaluator.readStateProperties]).toEqual(["up"]);
  });
});

describe("shape evaluator instance reuse", () => {
  test("does not carry field mutations between state evaluations", () => {
    const name = "MutatingBlock";
    const sources = makeSources({
      [`test/${name}`]: `class ${name} {
        private int count = 0;
        protected VoxelShape getShape(BlockState state, BlockGetter level, BlockPos pos, CollisionContext context) {
          this.count = this.count + 1;
          return this.count == 1 ? Shapes.block() : Shapes.empty();
        }
      }`,
    });
    const evaluator = new ShapeEvaluator({} as ModuleContext, sources);
    const candidate = { className: name, field: { descendantsOfType: () => [] } } as unknown as BlockCandidate;
    expect(evaluator.shape(candidate, schema, state, "getShape")).toEqual(box(0, 0, 0, 16, 16, 16));
    expect(evaluator.shape(candidate, schema, state, "getShape")).toEqual(box(0, 0, 0, 16, 16, 16));
  });
});

describe("occlusion shape fallback", () => {
  const fallback = box(1, 1, 1, 2, 2, 2);

  function occlusion(name: string, source: string) {
    const evaluator = new ShapeEvaluator({} as ModuleContext, makeSources({ [`test/${name}`]: source }));
    const candidate = { className: name, field: { descendantsOfType: () => [] } } as unknown as BlockCandidate;
    return evaluator.occlusionShape(candidate, schema, state, fallback);
  }

  test("reuses the render shape when getOcclusionShape is not overridden", () => {
    expect(occlusion("PlainOcclusionBlock", getShape("return Shapes.block();"))).toEqual(fallback);
  });

  test("still evaluates an overridden getOcclusionShape", () => {
    const name = "CustomOcclusionBlock";
    const source = `class ${name} {
      protected VoxelShape getShape(BlockState state, BlockGetter level, BlockPos pos, CollisionContext context) {
        return Shapes.block();
      }
      protected VoxelShape getOcclusionShape(BlockState state, BlockGetter level, BlockPos pos, CollisionContext context) {
        return Block.box(0.0, 0.0, 0.0, 8.0, 8.0, 8.0);
      }
    }`;
    expect(occlusion(name, source)).toEqual(shape8);
  });
});

function fakeCreation(className: string, args: unknown[]) {
  const creation = {
    childForFieldName: (field: string) =>
      field === "type" ? { text: className } : field === "arguments" ? { namedChildren: args } : null,
  };
  return {
    childForFieldName: () => null,
    descendantsOfType: (type: string) => (type === "object_creation_expression" ? [creation] : []),
  };
}

describe("shape result cache", () => {
  const fullBlock = box(0, 0, 0, 16, 16, 16);

  test("reuses a shape across blocks whose read fields are equal", () => {
    const name = "CachedShapeBlock";
    const sources = makeSources({
      [`test/${name}`]: `class ${name} {
        private static int calls = 0;
        protected VoxelShape getShape(BlockState state, BlockGetter level, BlockPos pos, CollisionContext context) {
          calls = calls + 1;
          return calls == 1 ? Shapes.block() : Shapes.empty();
        }
      }`,
    });
    const evaluator = new ShapeEvaluator({} as ModuleContext, sources);
    const candidate = (blockId: string) =>
      ({ blockId, className: name, field: { descendantsOfType: () => [] } }) as unknown as BlockCandidate;
    expect(evaluator.shape(candidate("a"), schema, state, "getShape")).toEqual(fullBlock);
    expect(evaluator.shape(candidate("b"), schema, state, "getShape")).toEqual(fullBlock);
  });

  test("does not share shapes when a read field differs", () => {
    const name = "FlagShapeBlock";
    const sources = makeSources({
      [`test/${name}`]: `class ${name} {
        private final boolean full;
        ${name}(boolean full) { this.full = full; }
        protected VoxelShape getShape(BlockState state, BlockGetter level, BlockPos pos, CollisionContext context) {
          return this.full ? Shapes.block() : Block.box(0.0, 0.0, 0.0, 8.0, 8.0, 8.0);
        }
      }`,
    });
    const evaluator = new ShapeEvaluator({} as ModuleContext, sources);
    const candidate = (blockId: string, value: boolean) =>
      ({
        blockId,
        className: name,
        field: fakeCreation(name, [{ type: value ? "true" : "false", text: String(value) }]),
      }) as unknown as BlockCandidate;
    expect(evaluator.shape(candidate("full", true), schema, state, "getShape")).toEqual(fullBlock);
    expect(evaluator.shape(candidate("small", false), schema, state, "getShape")).toEqual(box(0, 0, 0, 8, 8, 8));
  });
});

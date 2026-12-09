import { describe, expect, test } from "bun:test";

import type { ModuleContext } from "#core/pipeline/module";
import { ShapeEvaluator } from "#features/blocks/shapes/evaluator";
import type { BlockStateValues, ClassSources, StateProperty, StateSchema } from "#features/blocks/shapes/state";
import type { BlockCandidate } from "#features/blocks/types";

const AGE: StateProperty = {
  name: "age",
  kind: "integer",
  values: ["0", "1", "2", "3", "4", "5", "6", "7"],
  min: 0,
};

const schema: StateSchema = {
  properties: [AGE],
  byField: new Map([
    ["AGE", AGE],
    ["AGE_7", AGE],
  ]),
  defaults: new Map([["age", "0"]]),
  ignored: new Set(),
};

function sources(className: string, source: string): ClassSources {
  return {
    source: name => (name === className ? source : undefined),
    internalName: simpleName => (simpleName === className ? className : undefined),
    header: () => null,
  };
}

function candidate(fieldName: string, className: string): BlockCandidate {
  return {
    blockId: "test",
    fieldName,
    fieldNameLower: fieldName.toLowerCase(),
    className,
    typeText: "Block",
    field: { descendantsOfType: () => [] },
    variant: null,
  } as unknown as BlockCandidate;
}

function state(age: number): BlockStateValues {
  return { values: new Map([["age", String(age)]]) };
}

describe("random tick evaluation", () => {
  test("evaluates a plain state comparison", () => {
    const evaluator = new ShapeEvaluator(
      {} as ModuleContext,
      sources(
        "TestBlock1",
        `
        class TestBlock1 {
          protected boolean isRandomlyTicking(BlockState state) {
            return state.getValue(BlockStateProperties.AGE_7) < 7;
          }
        }
      `,
      ),
    );

    expect(
      evaluator.booleanMethod(candidate("TEST", "TestBlock1"), schema, state(6), "isRandomlyTicking"),
    ).toMatchObject({
      value: true,
    });
    const last = evaluator.booleanMethod(candidate("TEST", "TestBlock1"), schema, state(7), "isRandomlyTicking");
    expect(last?.value).toBe(false);
    expect([...(last?.reads ?? [])]).toEqual(["age"]);
  });

  test("follows helper methods such as getAgeProperty and isMaxAge", () => {
    const evaluator = new ShapeEvaluator(
      {} as ModuleContext,
      sources(
        "TestBlock2",
        `
        class TestBlock2 {
          private static final IntegerProperty AGE = BlockStateProperties.AGE_7;
          protected IntegerProperty getAgeProperty() { return AGE; }
          public int getMaxAge() { return 7; }
          public int getAge(BlockState state) { return (Integer)state.getValue(this.getAgeProperty()); }
          public final boolean isMaxAge(BlockState state) { return this.getAge(state) >= this.getMaxAge(); }
          protected boolean isRandomlyTicking(BlockState state) { return !this.isMaxAge(state); }
        }
      `,
      ),
    );

    expect(evaluator.booleanMethod(candidate("TEST", "TestBlock2"), schema, state(6), "isRandomlyTicking")?.value).toBe(
      true,
    );
    expect(evaluator.booleanMethod(candidate("TEST", "TestBlock2"), schema, state(7), "isRandomlyTicking")?.value).toBe(
      false,
    );
  });

  test("resolves state.is against the registered block field", () => {
    const evaluator = new ShapeEvaluator(
      {} as ModuleContext,
      sources(
        "TestBlock3",
        `
        class TestBlock3 {
          protected boolean isRandomlyTicking(BlockState state) {
            return state.is(Blocks.POTTED_OPEN_EYEBLOSSOM);
          }
        }
      `,
      ),
    );

    expect(
      evaluator.booleanMethod(candidate("POTTED_OPEN_EYEBLOSSOM", "TestBlock3"), schema, state(0), "isRandomlyTicking")
        ?.value,
    ).toBe(true);
    expect(
      evaluator.booleanMethod(candidate("POTTED_FERN", "TestBlock3"), schema, state(0), "isRandomlyTicking")?.value,
    ).toBe(false);
  });
});

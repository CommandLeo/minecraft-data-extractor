import { describe, expect, test } from "bun:test";

import type { ModuleContext } from "#core/pipeline/module";
import { ShapeEvaluator } from "#features/blocks/shapes/evaluator";
import type { BlockStateValues, ClassSources, StateProperty, StateSchema } from "#features/blocks/shapes/state";
import type { BlockCandidate } from "#features/blocks/types";

const LAYERS: StateProperty = {
  name: "layers",
  kind: "integer",
  values: ["1", "2", "3", "4", "5", "6", "7", "8"],
  min: 1,
};

const schema: StateSchema = {
  properties: [LAYERS],
  byField: new Map([["LAYERS", LAYERS]]),
  defaults: new Map([["layers", "1"]]),
  ignored: new Set(),
};

function sources(source: string): ClassSources {
  const internal = "SnowLayerBlock";
  return {
    source: name => (name === internal ? source : undefined),
    internalName: simpleName => (simpleName === "SnowLayerBlock" || simpleName === internal ? internal : undefined),
    header: () => null,
  };
}

function candidate(): BlockCandidate {
  return {
    blockId: "snow",
    fieldName: "SNOW",
    fieldNameLower: "snow",
    className: "SnowLayerBlock",
    typeText: "Block",
    field: { descendantsOfType: () => [] },
    variant: null,
  } as unknown as BlockCandidate;
}

function state(layers: number): BlockStateValues {
  return { values: new Map([["layers", String(layers)]]) };
}

const SNOW = `
  class SnowLayerBlock {
    protected boolean canBeReplaced(final BlockState state, final BlockPlaceContext context) {
      int layers = (Integer)state.getValue(LAYERS);
      if (!context.getItemInHand().is(this.asItem()) || layers >= 8) {
        return layers == 1;
      } else {
        return context.replacingClickedOnBlock() ? context.getClickedFace() == Direction.UP : true;
      }
    }
  }
`;

describe("placement replaceable evaluation", () => {
  test("models a different block placed into the same position", () => {
    const evaluator = new ShapeEvaluator({} as ModuleContext, sources(SNOW));
    const evaluate = (layers: number) =>
      evaluator.placementBooleanMethod(candidate(), schema, state(layers), "canBeReplaced", false)?.value;

    expect(evaluate(1)).toBe(true);
    expect(evaluate(2)).toBe(false);
    expect(evaluate(8)).toBe(false);
  });
});

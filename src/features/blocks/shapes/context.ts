import { createWarnOnce } from "#core/log";
import type { FeatureModule, ModuleContext } from "#core/pipeline/module";
import type { BlockModuleImpl, BlockRowState } from "#features/blocks/types";
import type { BlockData } from "#types/block";

import { getShapeEvaluator, type ShapeEvaluator } from "./evaluator.ts";
import { createSources } from "./sources.ts";
import type { ClassSources, StateSchema } from "./state.ts";

interface ShapeContext {
  sources: ClassSources;
  evaluator: ShapeEvaluator;
  schemaCache: Map<string, StateSchema>;
}

/** The sources, evaluator and schema cache shared by shape-reading block modules. */
export function createShapeContext(ctx: ModuleContext): ShapeContext {
  return {
    sources: createSources(ctx),
    evaluator: getShapeEvaluator(ctx),
    schemaCache: new Map(),
  };
}

/** Shape context plus a warning sink shared by modules that evaluate many per-state shapes. */
export function createShapeWarningContext(ctx: ModuleContext): ShapeContext & {
  warnOnce: (key: string, message: string) => void;
} {
  return { ...createShapeContext(ctx), warnOnce: createWarnOnce() };
}

interface ShapeModuleContext extends ShapeContext {
  warnOnce: (key: string, message: string) => void;
}

/** A block module that evaluates shapes per state and shares the shape context setup. */
export function createShapeModule(
  id: string,
  properties: readonly (keyof BlockData)[],
  apply: (row: BlockData, ctx: ModuleContext, state: BlockRowState, context: ShapeModuleContext) => void,
): FeatureModule<BlockData> {
  return {
    id,
    group: "block",
    properties,
    requires: ["block.collision", "shared.collision-shapes"],
    create(moduleCtx) {
      const context = createShapeWarningContext(moduleCtx);
      const impl: BlockModuleImpl = {
        apply(row, ctx, state) {
          apply(row, ctx, state, context);
        },
      };
      return impl;
    },
  };
}

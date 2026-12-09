import { getClassHierarchy } from "#core/classfile";
import { findMethodDeclaration, parseJavaSource } from "#core/java";
import type { ClassRef, FeatureModule, ModuleContext } from "#core/pipeline/module";
import type { Jar } from "#core/zip";
import { buildConditionalMap } from "#features/blocks/shapes/conditions";
import { createShapeContext } from "#features/blocks/shapes/context";
import { UnsupportedShape, type ShapeEvaluator } from "#features/blocks/shapes/evaluator";
import { block, empty, isFullShape } from "#features/blocks/shapes/shape";
import {
  defaultState,
  EMPTY_SCHEMA,
  enumerateStatesFor,
  getCachedSchema,
  type BlockStateValues,
  type ClassSources,
  type StateSchema,
} from "#features/blocks/shapes/state";
import type { BlockCandidate, BlockModuleImpl } from "#features/blocks/types";
import type { BlockData, EvaluatedBlockProperties } from "#types/block";

const BLOCK_PREFIX = "net/minecraft/world/level/block/";
const LIQUID_BLOCK_CONTAINER = `${BLOCK_PREFIX}LiquidBlockContainer`;
const BASE_BEHAVIOUR = `${BLOCK_PREFIX}state/BlockBehaviour`;

export const lightTraitsModule: FeatureModule<BlockData> = {
  id: "block.light-traits",
  group: "block",
  properties: ["lightDampening", "blocksSkylight", "usesShapeForLightOcclusion"],
  requires: ["block.collision", "shared.collision-shapes"],
  classes: ({ zip }) => lightTraitClassRefs(zip),
  create(moduleCtx) {
    const { sources, evaluator, schemaCache } = createShapeContext(moduleCtx);
    const impl: BlockModuleImpl = {
      apply(row, ctx, { candidate, props }) {
        const className = candidate.className ?? "";
        const internal = className ? sources.internalName(className) : undefined;
        const schema = internal ? getCachedSchema(schemaCache, sources, internal) : EMPTY_SCHEMA;
        const hasSource = internal !== undefined && sources.source(internal) !== undefined;
        const liquidContainer =
          internal !== undefined && ctx.classHierarchy.implementsInterface(internal, LIQUID_BLOCK_CONTAINER);
        const overridesPropagates =
          hasSource && ctx.classHierarchy.overridesMethod(className, "propagatesSkylightDown");
        const overridesDampening = hasSource && ctx.classHierarchy.overridesMethod(className, "getLightDampening");
        const usesFluid = overridesPropagates ? propagatesSkylightDownUsesFluid(internal, ctx, sources) : false;
        const names = lightStateProperties(
          candidate,
          ctx,
          schema,
          evaluator,
          className,
          overridesPropagates,
          overridesDampening,
        );
        const states = names.length > 0 ? enumerateStatesFor(schema, names) : [defaultState(schema)];
        const order = new Map(schema.properties.map((property, index) => [property.name, index]));
        const entries = states.map(state => ({
          values: state.values,
          value: computeLightTraitsForState(
            candidate,
            props,
            row.hasCollision !== false,
            schema,
            state,
            evaluator,
            hasSource,
            overridesPropagates,
            overridesDampening,
            usesFluid,
            liquidContainer,
          ),
        }));
        const lightDampening = buildConditionalMap(
          entries.map(entry => ({ values: entry.values, value: entry.value.lightDampening })),
          { order: name => order.get(name) ?? 1000 },
        );
        const blocksSkylight = buildConditionalMap(
          entries.map(entry => ({ values: entry.values, value: entry.value.blocksSkylight })),
          { order: name => order.get(name) ?? 1000 },
        );
        row.lightDampening = lightDampening;
        row.blocksSkylight = blocksSkylight;
        row.usesShapeForLightOcclusion = ctx.classHierarchy.overridesMethod(className, "useShapeForLightOcclusion");
      },
    };
    return impl;
  },
};

/** Block classes whose light dampening or skylight propagation differs from the defaults. */
function lightTraitClassRefs(zip: Jar): ClassRef[] {
  const hierarchy = getClassHierarchy(zip, BLOCK_PREFIX);
  const base = BASE_BEHAVIOUR;
  const methods = ["getLightDampening", "propagatesSkylightDown"];
  const refs = new Map<string, ClassRef>();
  for (const [name] of hierarchy.entries()) {
    for (let current: string | null = name; current && current !== base; current = hierarchy.superClass(current)) {
      const declared = hierarchy.methodNames(current);
      if (declared && methods.some(method => declared.has(method))) {
        refs.set(name, { key: name, names: [name] });
        break;
      }
    }
  }
  return [...refs.values()];
}

/** State properties that can change light dampening or skylight propagation for this block. */
function lightStateProperties(
  candidate: BlockCandidate,
  ctx: ModuleContext,
  schema: StateSchema,
  evaluator: ShapeEvaluator,
  className: string,
  overridesPropagates: boolean,
  overridesDampening: boolean,
): string[] {
  const names = new Set<string>();
  if (schema.properties.some(property => property.name === "waterlogged")) names.add("waterlogged");

  const shapeDependent =
    ctx.classHierarchy.isNonFullShape(className) ||
    ctx.classHierarchy.overridesMethod(className, "getShape") ||
    ctx.classHierarchy.overridesMethod(className, "getOcclusionShape");
  if (shapeDependent) {
    for (const property of schema.properties) names.add(property.name);
  }

  if (overridesPropagates) {
    const probe = evaluator.booleanMethod(candidate, schema, defaultState(schema), "propagatesSkylightDown");
    if (probe) {
      for (const name of probe.reads) names.add(name);
    } else {
      for (const property of schema.properties) names.add(property.name);
    }
  }
  if (overridesDampening) {
    for (const property of schema.properties) names.add(property.name);
  }

  return schema.properties.filter(property => names.has(property.name)).map(property => property.name);
}

function computeLightTraitsForState(
  candidate: BlockCandidate,
  props: EvaluatedBlockProperties,
  hasCollision: boolean,
  schema: StateSchema,
  state: BlockStateValues,
  evaluator: ShapeEvaluator,
  hasSource: boolean,
  overridesPropagates: boolean,
  overridesDampening: boolean,
  usesFluid: boolean,
  liquidContainer: boolean,
): { lightDampening: number; blocksSkylight: boolean } {
  let renderShape = hasCollision ? block() : empty();
  if (hasSource) {
    try {
      renderShape = evaluator.shape(candidate, schema, state, "getShape");
    } catch (error) {
      if (!(error instanceof UnsupportedShape)) throw error;
    }
  }

  const fluid =
    props.liquid ||
    state.values.get("waterlogged") === "true" ||
    // Kelp/seagrass containers hold water without a WATERLOGGED property.
    (liquidContainer && !state.values.has("waterlogged"));

  let propagates: boolean | null = null;
  if (hasSource && overridesPropagates) {
    if (usesFluid) {
      propagates = !fluid;
    } else {
      const override = evaluator.booleanMethod(candidate, schema, state, "propagatesSkylightDown");
      if (override) propagates = override.value;
    }
  }

  let dampening: number | null = null;
  if (hasSource && overridesDampening) {
    dampening = evaluator.numberMethod(candidate, schema, state, "getLightDampening");
  }

  let occlusion = empty();
  if (props.canOcclude) {
    try {
      occlusion = evaluator.occlusionShape(candidate, schema, state, renderShape);
    } catch (error) {
      if (!(error instanceof UnsupportedShape)) throw error;
      occlusion = renderShape;
    }
  }

  return resolveLightTraits(isFullShape(renderShape), isFullShape(occlusion), fluid, dampening, propagates);
}

export function resolveLightTraits(
  renderFull: boolean,
  solidRender: boolean,
  fluid: boolean,
  dampeningOverride: number | null,
  propagatesOverride: boolean | null,
): { lightDampening: number; blocksSkylight: boolean } {
  const propagates = propagatesOverride ?? (!renderFull && !fluid);
  const lightDampening = dampeningOverride ?? (solidRender ? 15 : propagates ? 0 : 1);
  return { lightDampening, blocksSkylight: !propagates };
}

/** `state.getFluidState().isEmpty()` overrides depend on the fluid, which the evaluator does not model. */
function propagatesSkylightDownUsesFluid(
  internal: string | undefined,
  ctx: ModuleContext,
  sources: ClassSources,
): boolean {
  for (let current = internal ?? null; current; current = ctx.classHierarchy.superClass(current)) {
    const source = sources.source(current);
    if (!source) continue;
    const method = findMethodDeclaration(parseJavaSource(source), "propagatesSkylightDown");
    if (method) return method.text.includes("getFluidState");
  }
  return false;
}

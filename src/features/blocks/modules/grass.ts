import { createWarnOnce } from "#core/log";
import type { FeatureModule, ModuleContext } from "#core/pipeline/module";
import { lightKills, parseStayAliveRule, type StayAliveRule } from "#features/blocks/parsers/grass";
import { buildConditionalMap, collapseEquivalentValues } from "#features/blocks/shapes/conditions";
import { createShapeContext } from "#features/blocks/shapes/context";
import { canonicalStateValue } from "#features/blocks/shapes/directions";
import { UnsupportedShape, type ShapeEvaluator } from "#features/blocks/shapes/evaluator";
import { empty, isFullShape, occludesUpFace, type VoxelShape } from "#features/blocks/shapes/shape";
import {
  defaultState,
  enumerateStatesFor,
  getCachedSchema,
  type BlockStateValues,
  type ClassSources,
  type StateSchema,
} from "#features/blocks/shapes/state";
import type { BlockCandidate, BlockModuleImpl } from "#features/blocks/types";
import type { BlockData, ConditionalBoolean, EvaluatedBlockProperties } from "#types/block";

import type { BlockRegistryData } from "./registry.ts";

const SPREADING_SNOWY_BLOCK = "net/minecraft/world/level/block/SpreadingSnowyBlock";
/** Used only when the decompiled method no longer has a parseable shape. */
const FALLBACK_STAY_ALIVE: StayAliveRule = {
  snowExemption: { blockId: "snow", propertyField: "LAYERS", value: "1" },
  fluidKills: true,
  lightDirection: "up",
  lightOperator: "<",
  lightThreshold: 15,
};

interface StateResult {
  state: BlockStateValues;
  value: boolean;
}

export const grassModule: FeatureModule<BlockData> = {
  id: "block.grass",
  group: "block",
  properties: ["killsGrass"],
  requires: ["block.collision", "block.registry", "shared.collision-shapes"],
  classes: [{ key: "spreadingSnowyBlock", names: [SPREADING_SNOWY_BLOCK] }],
  create(moduleCtx) {
    const { sources, evaluator, schemaCache } = createShapeContext(moduleCtx);
    const blockIds = moduleCtx.data<BlockRegistryData>("block.registry").blockIds;
    const rule = parseStayAliveRule(moduleCtx.source("spreadingSnowyBlock"), blockIds);
    if (!rule) {
      const warnOnce = createWarnOnce();
      warnOnce(
        "grass-rule",
        "block.grass: SpreadingSnowyBlock.canStayAlive could not be parsed; using the fallback rule",
      );
    }

    const impl: BlockModuleImpl = {
      apply(row, ctx, { candidate, props }) {
        row.killsGrass = computeKillsGrass(
          candidate,
          props,
          ctx,
          sources,
          evaluator,
          schemaCache,
          rule ?? FALLBACK_STAY_ALIVE,
        );
      },
    };
    return impl;
  },
};

interface KillsBlock {
  candidate: BlockCandidate;
  props: EvaluatedBlockProperties;
  evaluator: ShapeEvaluator;
  schema: StateSchema;
  rule: StayAliveRule;
  useShape: boolean;
  liquidContainer: boolean;
  dampensLight: boolean;
}

function computeKillsGrass(
  candidate: BlockCandidate,
  props: EvaluatedBlockProperties,
  ctx: ModuleContext,
  sources: ClassSources,
  evaluator: ShapeEvaluator,
  schemaCache: Map<string, StateSchema>,
  rule: StayAliveRule,
): ConditionalBoolean {
  const className = candidate.className ?? "";
  const internal = candidate.className ? sources.internalName(candidate.className) : undefined;
  const schema = internal ? getCachedSchema(schemaCache, sources, internal) : emptySchema();
  // Class-shape checks are per block; the per-state path runs hundreds of times for some blocks.
  const block: KillsBlock = {
    candidate,
    props,
    evaluator,
    schema,
    rule,
    useShape: ctx.classHierarchy.overridesMethod(className, "useShapeForLightOcclusion"),
    liquidContainer: isLiquidContainer(className, sources, ctx),
    dampensLight: ctx.classHierarchy.overridesMethod(className, "getLightDampening"),
  };
  const defaultValues = defaultState(schema);
  const stateProperties = statePropertiesForKills(schema, props, className, ctx, rule);
  if (stateProperties.length === 0) {
    return computeKillsGrassForState(block, defaultValues);
  }

  const rows: StateResult[] = [];
  for (const state of enumerateStatesFor(schema, stateProperties, new Map())) {
    rows.push({ state, value: computeKillsGrassForState(block, state) });
  }
  const order = new Map(stateProperties.map((name, index) => [name, index]));
  return collapseEquivalentValues(
    buildConditionalMap(
      rows.map(row => ({ values: row.state.values, value: row.value })),
      { order: name => order.get(name) ?? 1000 },
    ),
    canonicalStateValue,
  );
}

function statePropertiesForKills(
  schema: StateSchema,
  props: EvaluatedBlockProperties,
  className: string,
  ctx: ModuleContext,
  rule: StayAliveRule,
): string[] {
  const names: string[] = [];
  const add = (name: string) => {
    if (!names.includes(name) && schema.properties.some(property => property.name === name)) names.push(name);
  };

  add("waterlogged");
  if (rule.snowExemption) {
    const property = schema.byField.get(rule.snowExemption.propertyField);
    add(property?.name ?? rule.snowExemption.propertyField.toLowerCase());
  }
  if (props.liquid) {
    add("level");
    return names;
  }

  const shapeDependent =
    props.canOcclude &&
    (ctx.classHierarchy.overridesMethod(className, "useShapeForLightOcclusion") ||
      ctx.classHierarchy.isNonFullShape(className));
  if (shapeDependent) {
    for (const property of schema.properties) add(property.name);
  }
  return names;
}

function computeKillsGrassForState(block: KillsBlock, state: BlockStateValues): boolean {
  const { candidate, props, evaluator, schema, rule } = block;
  if (isSnowExempt(rule, candidate.blockId, schema, state)) return false;

  const fluidFull =
    (props.liquid && isFullLiquidLevel(state.values.get("level"))) ||
    state.values.get("waterlogged") === "true" ||
    // Kelp/seagrass containers have full water but no WATERLOGGED property.
    (block.liquidContainer && !state.values.has("waterlogged"));
  // Full fluid decides the result on its own, so the shapes are not needed for these states.
  if (fluidFull && rule.fluidKills) return true;

  let renderShape: VoxelShape;
  let occlusionShape: VoxelShape;
  try {
    renderShape = evaluator.shape(candidate, schema, state, "getShape");
  } catch (error) {
    if (!(error instanceof UnsupportedShape)) throw error;
    renderShape = props.canOcclude ? { boxes: [{ minX: 0, minY: 0, minZ: 0, maxX: 16, maxY: 16, maxZ: 16 }] } : empty();
  }
  if (props.canOcclude) {
    try {
      occlusionShape = evaluator.occlusionShape(candidate, schema, state, renderShape);
    } catch (error) {
      if (!(error instanceof UnsupportedShape)) throw error;
      occlusionShape = renderShape;
    }
  } else {
    occlusionShape = empty();
  }

  const solidRender = isFullShape(occlusionShape);
  const propagatesSkylight = !isFullShape(renderShape) && !fluidFull;
  const overriddenDampening = block.dampensLight
    ? evaluator.numberMethod(candidate, schema, state, "getLightDampening")
    : null;
  const lightDampening = overriddenDampening ?? (solidRender ? 15 : propagatesSkylight ? 0 : 1);

  const faceOccludes = block.useShape && rule.lightDirection === "up" && occludesUpFace(occlusionShape);
  return lightKills(rule, lightDampening) || faceOccludes;
}

export function isSnowExempt(
  rule: StayAliveRule,
  blockId: string,
  schema: StateSchema,
  state: BlockStateValues,
): boolean {
  const exemption = rule.snowExemption;
  if (!exemption || blockId !== exemption.blockId) return false;
  const property =
    schema.byField.get(exemption.propertyField) ??
    schema.properties.find(entry => entry.name === exemption.propertyField.toLowerCase());
  const value = property ? (state.values.get(property.name) ?? "") : "";
  return value === exemption.value;
}

function isLiquidContainer(className: string, sources: ClassSources, ctx: ModuleContext): boolean {
  const internal = sources.internalName(className);
  return (
    internal !== undefined &&
    ctx.classHierarchy.implementsInterface(internal, "net/minecraft/world/level/block/LiquidBlockContainer")
  );
}

function isFullLiquidLevel(level: string | undefined): boolean {
  if (level === undefined) return true;
  const value = Number(level);
  return value === 0 || value >= 8;
}

function emptySchema(): StateSchema {
  return { properties: [], byField: new Map(), defaults: new Map(), ignored: new Set() };
}

import { parseJavaSource } from "#core/java";
import { createWarnOnce } from "#core/log";
import { UnsupportedFeature, type FeatureModule, type ModuleContext } from "#core/pipeline/module";
import { parseSpawnRule } from "#features/blocks/parsers/spawn";
import { buildConditionalMap, collapseEquivalentValues } from "#features/blocks/shapes/conditions";
import { createShapeContext } from "#features/blocks/shapes/context";
import { canonicalStateValue } from "#features/blocks/shapes/directions";
import { UnsupportedShape, type ShapeEvaluator } from "#features/blocks/shapes/evaluator";
import { block, empty, hasFullFace, type VoxelShape } from "#features/blocks/shapes/shape";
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
import { parseEntityTypeFieldIds, parseStringFactoryIds } from "#features/shared/id-constants";
import type { BlockData, ConditionalBoolean, EvaluatedBlockProperties, LightEmissionValue } from "#types/block";

const warners = new WeakMap<ModuleContext, (key: string, message: string) => void>();

export const isValidSpawnModule: FeatureModule<BlockData> = {
  id: "block.is-valid-spawn",
  group: "block",
  properties: ["spawnable", "spawnableFor"],
  requires: ["block.collision", "block.light", "block.class-traits", "shared.collision-shapes"],
  classes: [
    { key: "entityTypes", names: ["net/minecraft/world/entity/EntityTypes"] },
    { key: "entityTypeIds", names: ["net/minecraft/world/entity/EntityTypeIds"] },
  ],
  create(moduleCtx) {
    const blocksSource = moduleCtx.source("blocks");
    if (!blocksSource) throw new UnsupportedFeature("Blocks.java is missing");
    const blocksTree = parseJavaSource(blocksSource);
    const entityIds = parseStringFactoryIds(moduleCtx.source("entityTypeIds"));
    const entityFields = parseEntityTypeFieldIds(moduleCtx.source("entityTypes"), entityIds);
    if (entityFields.size === 0) throw new UnsupportedFeature("EntityTypes fields were not found");
    const { sources, evaluator, schemaCache } = createShapeContext(moduleCtx);

    const impl: BlockModuleImpl = {
      setters: {
        isValidSpawn(props, { args }) {
          const rule = parseSpawnRule(args[0], blocksTree, entityFields);
          if (rule) props.spawnRule = rule;
        },
      },
      apply(row, ctx, { candidate, props }) {
        const rule = props.spawnRule;
        if (rule?.kind === "never") {
          row.spawnable = false;
          row.spawnableFor = null;
          return;
        }
        if (rule?.kind === "always") {
          row.spawnable = true;
          row.spawnableFor = null;
          return;
        }
        if (rule?.kind === "entities") {
          row.spawnable = false;
          row.spawnableFor = [...rule.ids].toSorted();
          return;
        }
        if (rule?.kind === "fireImmune") {
          row.spawnable = false;
          row.spawnableFor = ["fireImmune"];
          return;
        }
        row.spawnable = computeDefaultSpawn(
          candidate,
          props,
          row.hasCollision !== false,
          row.canOcclude ?? false,
          ctx,
          sources,
          evaluator,
          schemaCache,
        );
        row.spawnableFor = null;
      },
    };
    return impl;
  },
};

function computeDefaultSpawn(
  candidate: BlockCandidate,
  props: EvaluatedBlockProperties,
  hasCollision: boolean,
  canOcclude: boolean,
  ctx: ModuleContext,
  sources: ClassSources,
  evaluator: ShapeEvaluator,
  schemaCache: Map<string, StateSchema>,
): ConditionalBoolean {
  const className = candidate.className ?? "";
  const internal = className ? sources.internalName(className) : undefined;
  const schema = internal ? getCachedSchema(schemaCache, sources, internal) : EMPTY_SCHEMA;
  if (!hasCollision && !ctx.classHierarchy.overridesMethod(className, "getBlockSupportShape")) return false;
  const stateNames = new Set<string>();
  collectLightProperties(props.lightEmission, stateNames);

  if (
    internal &&
    (ctx.classHierarchy.isNonFullShape(className) ||
      ctx.classHierarchy.overridesMethod(className, "getBlockSupportShape"))
  ) {
    try {
      supportShape(candidate, schema, defaultState(schema), ctx, sources, evaluator, canOcclude);
    } catch (error) {
      if (!(error instanceof UnsupportedShape)) throw error;
    }
    for (const name of evaluator.readStatePropertiesFor(candidate)) stateNames.add(name);
  }

  const entries = enumerateStatesFor(schema, stateNames).map(state => ({
    values: state.values,
    value: computeForState(candidate, schema, state, props.lightEmission, ctx, sources, evaluator, canOcclude),
  }));
  return collapseEquivalentValues(buildConditionalMap(entries), canonicalStateValue);
}

function computeForState(
  candidate: BlockCandidate,
  schema: StateSchema,
  state: BlockStateValues,
  lightEmission: LightEmissionValue,
  ctx: ModuleContext,
  sources: ClassSources,
  evaluator: ShapeEvaluator,
  canOcclude: boolean,
): boolean {
  if (!hasFullFace(supportShape(candidate, schema, state, ctx, sources, evaluator, canOcclude), "up")) return false;
  return lightEmissionAt(lightEmission, state) < 14;
}

function supportShape(
  candidate: BlockCandidate,
  schema: StateSchema,
  state: BlockStateValues,
  ctx: ModuleContext,
  sources: ClassSources,
  evaluator: ShapeEvaluator,
  canOcclude: boolean,
): VoxelShape {
  const className = candidate.className ?? "";
  const internal = className ? sources.internalName(className) : undefined;
  if (!internal) return block();
  try {
    return ctx.classHierarchy.overridesMethod(className, "getBlockSupportShape")
      ? evaluator.shape(candidate, schema, state, "getBlockSupportShape")
      : evaluator.collisionShape(candidate, schema, state);
  } catch (error) {
    if (!(error instanceof UnsupportedShape)) throw error;
    warnOnce(
      ctx,
      `isValidSpawn:${internal}`,
      `isValidSpawn: could not evaluate the support shape of ${className}: ${error.message}`,
    );
    return canOcclude ? block() : empty();
  }
}

type LightNode = number | { [key: string]: LightNode };

function collectLightProperties(value: LightEmissionValue | undefined, names: Set<string>): void {
  if (typeof value !== "object" || value === null) return;
  for (const [key, child] of Object.entries(value)) {
    const [name] = key.split("=");
    if (name) names.add(name);
    collectLightProperties(child as LightEmissionValue, names);
  }
}

export function lightEmissionAt(value: LightEmissionValue | undefined, state: BlockStateValues): number {
  if (typeof value === "number") return value;
  if (!value) return 0;
  let node: LightNode = value as LightNode;
  while (typeof node !== "number") {
    let next: LightNode | undefined;
    for (const [key, child] of Object.entries(node)) {
      const [name, expected] = key.split("=");
      if (name && state.values.get(name) === expected) {
        next = child;
        break;
      }
    }
    if (next === undefined) return 0;
    node = next;
  }
  return node;
}

function warnOnce(ctx: ModuleContext, key: string, message: string): void {
  let warn = warners.get(ctx);
  if (!warn) {
    warn = createWarnOnce();
    warners.set(ctx, warn);
  }
  warn(key, message);
}

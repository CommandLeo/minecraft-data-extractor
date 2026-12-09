import { getClassHierarchy, type ClassHierarchy } from "#core/classfile";
import { UnsupportedFeature, type ClassRef, type FeatureModule } from "#core/pipeline/module";
import type { Jar } from "#core/zip";
import type { BlockRegistryData } from "#features/blocks/modules/registry";
import { parseBlockFieldIds } from "#features/blocks/parsers/block-ids";
import { parseLiquidFluids } from "#features/blocks/parsers/liquid";
import {
  collectConditionNames,
  conditionValueAt,
  parseDoorOpenByHand,
  parseFluidKind,
  parseFluidProperty,
  parsePathTypeTags,
  taggedPathType,
  type FluidKind,
} from "#features/blocks/parsers/pathfinding";
import {
  compilePathMethod,
  defaultPathfindable,
  type CompiledPathMethod,
  type PathEvalContext,
} from "#features/blocks/parsers/pathfinding-source";
import { buildConditionalMap, collapseEquivalentValues } from "#features/blocks/shapes/conditions";
import { canonicalStateValue } from "#features/blocks/shapes/directions";
import { createSources } from "#features/blocks/shapes/sources";
import {
  defaultState,
  enumerateStatesFor,
  getCachedSchema,
  type ClassSources,
  type StateSchema,
} from "#features/blocks/shapes/state";
import type { BlockModuleImpl } from "#features/blocks/types";
import type { BlockTagData } from "#features/shared/block-tags";
import type { TagIdData } from "#features/shared/tag-ids";
import type { BlockData } from "#types/block";

const BLOCK_PREFIX = "net/minecraft/world/level/block/";
const BASE_BEHAVIOUR = `${BLOCK_PREFIX}state/BlockBehaviour`;
const LIQUID_BLOCK = `${BLOCK_PREFIX}LiquidBlock`;
const BLOCK_SET_TYPE = `${BLOCK_PREFIX}state/properties/BlockSetType`;
const WALK_NODE_EVALUATOR = "net/minecraft/world/level/pathfinder/WalkNodeEvaluator";
const NODE_EVALUATOR = "net/minecraft/world/level/pathfinder/NodeEvaluator";
const PATH_TYPE = "net/minecraft/world/level/pathfinder/PathType";
const CAMPFIRE_BLOCK = `${BLOCK_PREFIX}CampfireBlock`;
const STATIC_CLASS_REFS: ClassRef[] = [
  { key: "blockSetType", names: [BLOCK_SET_TYPE] },
  { key: "walkNodeEvaluator", names: [WALK_NODE_EVALUATOR] },
  { key: "nodeEvaluator", names: [NODE_EVALUATOR] },
  { key: "pathType", names: [PATH_TYPE] },
  { key: "campfire", names: [CAMPFIRE_BLOCK] },
];

export const pathfindingModule: FeatureModule<BlockData> = {
  id: "block.pathfinding",
  group: "block",
  properties: ["pathfindableLand", "pathfindableWater", "pathfindableAir", "pathType"],
  requires: ["block.collision-shapes", "shared.block-tags", "shared.tag-ids"],
  classes: ({ zip }) => pathfindingClassRefs(zip),
  create(moduleCtx) {
    const tags = moduleCtx.data<BlockTagData>("shared.block-tags");
    const registry = moduleCtx.data<BlockRegistryData>("block.registry");
    const tagIds = namespacedTagIds(moduleCtx.data<TagIdData>("shared.tag-ids").ids.blocks);
    const sources = createSources(moduleCtx);
    const schemaCache = new Map<string, StateSchema>();
    const doorOpenByField = parseDoorOpenByHand(moduleCtx.source("blocks"), moduleCtx.source("blockSetType"));
    const liquidFields = parseLiquidFluids(moduleCtx.source("blocks"));
    const pathTypeTags = parsePathTypeTags(moduleCtx.source("pathType"), tagIds);
    const blockNames = new Map([
      ...registry.blockIds.ids,
      ...registry.blockIds.itemIds,
      ...parseBlockFieldIds(moduleCtx.source("blocks"), registry.blockIds),
    ]);
    const compileOptions = { blockIds: registry.blockIds, blockNames, tagIds };
    const litCampfire = compilePathMethod(moduleCtx.source("campfire"), "isLitCampfire", compileOptions);
    const burning = compilePathMethod(moduleCtx.source("nodeEvaluator"), "isBurningBlock", {
      ...compileOptions,
      staticCalls: new Map([["CampfireBlock.isLitCampfire", litCampfire?.evaluate ?? (() => false)]]),
    });
    const pathType = compilePathMethod(moduleCtx.source("walkNodeEvaluator"), "getPathTypeFromState", {
      ...compileOptions,
      calls: new Map([["isBurningBlock", burning?.evaluate ?? (() => false)]]),
    });
    if (!burning || !pathType) throw new UnsupportedFeature("pathfinder methods were not found");

    const pathfindableCache = new Map<string, CompiledPathMethod | null>();
    const pathfindableFor = (internal: string | undefined): CompiledPathMethod | null => {
      let current: string | null = internal ?? null;
      while (current) {
        const methods = moduleCtx.classHierarchy.methodNames(current);
        if (methods?.has("isPathfindable")) {
          if (current === BASE_BEHAVIOUR) return null;
          if (!pathfindableCache.has(current)) {
            const source = sources.source(current);
            const compiled = source ? compilePathMethod(source, "isPathfindable", compileOptions) : null;
            pathfindableCache.set(current, compiled);
          }
          return pathfindableCache.get(current) ?? null;
        }
        current = moduleCtx.classHierarchy.superClass(current);
      }
      return null;
    };

    const impl: BlockModuleImpl = {
      apply(row, ctx, { candidate }) {
        const internal = candidate.className ? sources.internalName(candidate.className) : undefined;
        const schema = internal ? getCachedSchema(schemaCache, sources, internal) : undefined;
        if (!schema) {
          row.pathfindableLand = true;
          row.pathfindableWater = false;
          row.pathfindableAir = true;
          row.pathType = "open";
          return;
        }
        const blockTags = tags.blockTagsMap.get(`minecraft:${candidate.blockId}`) ?? [];
        const tagSet = new Set(blockTags);
        const compiled = pathfindableFor(internal);
        const fluid = fluidInfoFor(internal, sources, candidate.fieldName, liquidFields, ctx.classHierarchy);
        const extendsClass = (simpleName: string): boolean => {
          if (!internal) return false;
          const target = sources.internalName(simpleName);
          return target !== undefined && ctx.classHierarchy.extendsClass(internal, target);
        };

        const fluidProperty = fluid.property
          ? (schema.byField.get(fluid.property)?.name ??
            schema.properties.find(entry => entry.name === fluid.property!.toLowerCase())?.name)
          : undefined;
        const fields = new Set<string>();
        for (const method of [compiled, pathType, burning, litCampfire]) {
          if (!method) continue;
          for (const field of method.reads) fields.add(field);
        }
        const names = new Set<string>();
        collectConditionNames(row.fullCube, names);
        for (const field of fields) {
          const property =
            schema.byField.get(field) ?? schema.properties.find(entry => entry.name === field.toLowerCase());
          if (property) names.add(property.name);
        }
        if (fluidProperty) names.add(fluidProperty);
        const states = names.size > 0 ? enumerateStatesFor(schema, names) : [defaultState(schema)];
        const order = new Map(schema.properties.map((property, index) => [property.name, index]));
        const entries = states.map(state => {
          const fullCube = conditionValueAt(row.fullCube, state, schema, false);
          const base: PathEvalContext = {
            kind: "land",
            state: state.values,
            schema,
            fullCube,
            fluidKind: fluid.kind,
            fluidProperty,
            hasCollision: row.hasCollision !== false,
            blockId: candidate.blockId,
            tags: tagSet,
            extendsClass,
            doorOpenByHand: doorOpenByField.get(candidate.fieldName) ?? false,
            pathfindableLand: false,
          };
          const land = pathfindableValue(compiled, { ...base, kind: "land" });
          const water = pathfindableValue(compiled, { ...base, kind: "water" });
          const air = pathfindableValue(compiled, { ...base, kind: "air" });
          const tagged = taggedPathType(tagSet, pathTypeTags);
          const value = tagged ?? pathType.evaluate({ ...base, pathfindableLand: land });
          return {
            state,
            land,
            water,
            air,
            pathType: typeof value === "string" ? value : "blocked",
          };
        });

        const buildBoolean = (field: "land" | "water" | "air") =>
          collapseEquivalentValues(
            buildConditionalMap<boolean>(
              entries.map(entry => ({ values: entry.state.values, value: entry[field] })),
              { order: name => order.get(name) ?? 1000 },
            ),
            canonicalStateValue,
          );
        const buildString = () =>
          collapseEquivalentValues(
            buildConditionalMap<string>(
              entries.map(entry => ({ values: entry.state.values, value: entry.pathType })),
              { order: name => order.get(name) ?? 1000 },
            ),
            canonicalStateValue,
          );
        row.pathfindableLand = buildBoolean("land");
        row.pathfindableWater = buildBoolean("water");
        row.pathfindableAir = buildBoolean("air");
        row.pathType = buildString();
      },
    };
    return impl;
  },
};

function pathfindableValue(compiled: CompiledPathMethod | null, ctx: PathEvalContext): boolean {
  return compiled ? truthy(compiled.evaluate(ctx)) : defaultPathfindable(ctx);
}

function truthy(value: unknown): boolean {
  return value === true;
}

function namespacedTagIds(ids: ReadonlyMap<string, string>): Map<string, string> {
  return new Map([...ids].map(([name, tag]) => [name, tag.startsWith("minecraft:") ? tag : `minecraft:${tag}`]));
}

function fluidInfoFor(
  internal: string | undefined,
  sources: ClassSources,
  candidateField: string,
  liquidFields: ReadonlyMap<string, string>,
  hierarchy: ClassHierarchy,
): { kind: FluidKind; property: string | null } {
  if (internal && hierarchy.extendsClass(internal, LIQUID_BLOCK)) {
    return { kind: (liquidFields.get(candidateField) as FluidKind) ?? "none", property: null };
  }
  let current: string | null = internal ?? null;
  while (current) {
    const source = sources.source(current);
    if (source) {
      const kind = parseFluidKind(source);
      if (kind !== null) {
        return { kind, property: kind === "waterlogged" ? parseFluidProperty(source) : null };
      }
    }
    current = sources.header(current)?.superClass ?? null;
  }
  return { kind: "none", property: null };
}

function pathfindingClassRefs(zip: Jar): ClassRef[] {
  const refs = new Map<string, ClassRef>();
  for (const [name, info] of getClassHierarchy(zip, BLOCK_PREFIX).entries()) {
    if (name === BASE_BEHAVIOUR || name.includes("$")) continue;
    if (info.methodNames.has("isPathfindable") || info.methodNames.has("getFluidState")) {
      refs.set(name, { key: name, names: [name] });
    }
  }
  for (const ref of STATIC_CLASS_REFS) {
    if (zip.getEntry(`${ref.names[0]}.class`)) refs.set(ref.key, ref);
  }
  return [...refs.values()];
}

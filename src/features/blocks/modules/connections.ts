import { UnsupportedFeature, type FeatureModule, type ModuleContext } from "#core/pipeline/module";
import { type BlockRegistryData } from "#features/blocks/modules/registry";
import { parseConnectionExceptions } from "#features/blocks/parsers/connections";
import { buildConditionalMap, collapseEquivalentValues } from "#features/blocks/shapes/conditions";
import { createShapeContext } from "#features/blocks/shapes/context";
import { HORIZONTAL_DIRECTIONS, canonicalStateValue } from "#features/blocks/shapes/directions";
import { UnsupportedShape, type ShapeEvaluator } from "#features/blocks/shapes/evaluator";
import { block, empty, hasFullFace, type VoxelShape } from "#features/blocks/shapes/shape";
import {
  EMPTY_SCHEMA,
  defaultState,
  enumerateStatesFor,
  getCachedSchema,
  type BlockStateValues,
  type StateSchema,
} from "#features/blocks/shapes/state";
import type { BlockCandidate, BlockModuleImpl } from "#features/blocks/types";
import type { TagIdData } from "#features/shared/tag-ids";
import type { BlockData, ConditionalBoolean } from "#types/block";

export interface ConnectionTraits {
  fullFace: boolean;
  fence: boolean;
  fenceGate: boolean;
  wall: boolean;
  pane: boolean;
  exception: boolean;
}

interface ConnectionFlags {
  fenceAttachable: boolean;
  wallAttachable: boolean;
  paneAttachable: boolean;
}

export const connectionsModule: FeatureModule<BlockData> = {
  id: "block.connections",
  group: "block",
  properties: ["fenceAttachable", "wallAttachable", "paneAttachable"],
  requires: ["block.collision", "block.registry", "block.tags", "shared.collision-shapes", "shared.tag-ids"],
  create(moduleCtx) {
    const { sources, evaluator, schemaCache } = createShapeContext(moduleCtx);
    const exceptions = parseConnectionExceptions(
      moduleCtx.source("net/minecraft/world/level/block/Block"),
      moduleCtx.source("blocks"),
      moduleCtx.data<BlockRegistryData>("block.registry").blockIds,
      moduleCtx.data<TagIdData>("shared.tag-ids").ids.blocks,
    );
    if (!exceptions) throw new UnsupportedFeature("Block.isExceptionForConnection() was not found");
    const exceptionClasses = exceptions.classes
      .map(name => sources.internalName(name, "net/minecraft/world/level/block/Block"))
      .filter((name): name is string => name !== undefined);

    const impl: BlockModuleImpl = {
      apply(row, ctx, { candidate }) {
        const className = candidate.className ?? "";
        const internal = candidate.className ? sources.internalName(candidate.className) : undefined;
        const schema = internal ? getCachedSchema(schemaCache, sources, internal) : EMPTY_SCHEMA;

        const tags = row.blockTags ?? [];
        const exception =
          exceptions.blocks.includes(candidate.blockId) ||
          exceptions.tags.some(tag => tags.includes(tag)) ||
          (internal !== undefined && exceptionClasses.some(name => ctx.classHierarchy.extendsClass(internal, name)));
        const traits = {
          fence: tags.includes("minecraft:fences"),
          fenceGate: tags.includes("minecraft:fence_gates"),
          wall: tags.includes("minecraft:walls"),
          // extendsClass takes internal names, unlike overridesMethod.
          pane: internal
            ? ctx.classHierarchy.extendsClass(internal, "net/minecraft/world/level/block/IronBarsBlock")
            : false,
          exception,
        };

        const rows: Array<{ state: BlockStateValues; flags: ConnectionFlags }> = [];
        try {
          if (internal) {
            let names = new Set<string>();
            let states = [defaultState(schema)];
            for (;;) {
              rows.length = 0;
              for (const state of states) {
                const support = supportShape(candidate, className, schema, state, ctx, evaluator);
                rows.push({
                  state,
                  flags: computeConnectionFlags({
                    fullFace:
                      row.hasCollision !== false && HORIZONTAL_DIRECTIONS.some(face => hasFullFace(support, face)),
                    ...traits,
                  }),
                });
              }
              const reads = evaluator.readStatePropertiesFor(candidate);
              if (reads.size === names.size) break;
              names = new Set(reads);
              states = enumerateStatesFor(schema, names);
            }
          }
        } catch (error) {
          if (!(error instanceof UnsupportedShape)) throw error;
          rows.length = 0;
          const support = row.canOcclude ? block() : empty();
          const flags = computeConnectionFlags({
            fullFace: row.hasCollision !== false && HORIZONTAL_DIRECTIONS.some(face => hasFullFace(support, face)),
            ...traits,
          });
          row.fenceAttachable = flags.fenceAttachable;
          row.wallAttachable = flags.wallAttachable;
          row.paneAttachable = flags.paneAttachable;
          return;
        }

        if (rows.length === 0) {
          const flags = computeConnectionFlags({ fullFace: false, ...traits });
          row.fenceAttachable = flags.fenceAttachable;
          row.wallAttachable = flags.wallAttachable;
          row.paneAttachable = flags.paneAttachable;
          return;
        }

        const fields = buildConnectionFields(schema, rows);
        row.fenceAttachable = fields.fenceAttachable;
        row.wallAttachable = fields.wallAttachable;
        row.paneAttachable = fields.paneAttachable;
      },
    };
    return impl;
  },
};

const CONNECTION_FIELDS = ["fenceAttachable", "wallAttachable", "paneAttachable"] as const;

export function buildConnectionFields(
  schema: StateSchema,
  rows: ReadonlyArray<{ state: BlockStateValues; flags: ConnectionFlags }>,
): Pick<BlockData, (typeof CONNECTION_FIELDS)[number]> {
  const order = new Map(schema.properties.map((property, index) => [property.name, index]));
  const result = {} as Pick<BlockData, (typeof CONNECTION_FIELDS)[number]>;
  for (const field of CONNECTION_FIELDS) {
    const entries = rows.map(({ state, flags }) => ({ values: state.values, value: flags[field] }));
    result[field] = collapseEquivalentValues(
      buildConditionalMap(entries, { order: name => order.get(name) ?? 1000 }),
      canonicalStateValue,
    ) as ConditionalBoolean;
  }
  return result;
}

function supportShape(
  candidate: BlockCandidate,
  className: string,
  schema: StateSchema,
  state: BlockStateValues,
  ctx: ModuleContext,
  evaluator: ShapeEvaluator,
): VoxelShape {
  return ctx.classHierarchy.overridesMethod(className, "getBlockSupportShape")
    ? evaluator.shape(candidate, schema, state, "getBlockSupportShape")
    : evaluator.collisionShape(candidate, schema, state);
}

export function computeConnectionFlags(traits: ConnectionTraits): ConnectionFlags {
  const fullFace = !traits.exception && traits.fullFace;
  return {
    fenceAttachable: fullFace || traits.fence || traits.fenceGate,
    wallAttachable: fullFace || traits.wall || traits.pane || traits.fenceGate,
    paneAttachable: fullFace || traits.wall || traits.pane,
  };
}

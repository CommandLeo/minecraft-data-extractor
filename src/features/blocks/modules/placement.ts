import { type ClassHierarchy, getClassHierarchy } from "#core/classfile";
import { createWarnOnce, printDebug } from "#core/log";
import type { ClassRef, FeatureModule } from "#core/pipeline/module";
import type { Jar } from "#core/zip";
import { parseBlockFieldIds } from "#features/blocks/parsers/block-ids";
import { createPlacementParser } from "#features/blocks/parsers/placement";
import { createSources } from "#features/blocks/shapes/sources";
import type { ClassSources } from "#features/blocks/shapes/state";
import type { BlockModuleImpl } from "#features/blocks/types";
import type { TagIdData } from "#features/shared/tag-ids";
import type { BlockData, PlacementConditions, PlacementTerm } from "#types/block";

import type { BlockRegistryData } from "./registry.ts";

const BLOCK_PREFIX = "net/minecraft/world/level/block/";
const BLOCKS_CLASS = `${BLOCK_PREFIX}Blocks`;
const BLOCK_STATE_PROPERTIES = `${BLOCK_PREFIX}state/properties/BlockStateProperties`;

export const placementConditionsModule: FeatureModule<BlockData> = {
  id: "block.placement-conditions",
  group: "block",
  properties: ["placementConditions"],
  requires: ["block.registry", "shared.tag-ids"],
  classes: ({ zip }) => [
    ...placementClassRefs(zip),
    { key: "blocks", names: [BLOCKS_CLASS] },
    {
      key: BLOCK_STATE_PROPERTIES,
      names: [BLOCK_STATE_PROPERTIES],
    },
  ],
  create(ctx) {
    const sources = createSources(ctx);
    const blocks = ctx.data<BlockRegistryData>("block.registry").blockIds;
    const tags = ctx.data<TagIdData>("shared.tag-ids").ids;
    const blockNames = new Map([...blocks.ids, ...blocks.itemIds, ...parseBlockFieldIds(ctx.source("blocks"), blocks)]);
    const parser = createPlacementParser(sources, { blocks: blockNames, tags: tags.blocks });
    const debugged = new Set<string>();
    const warnOnce = createWarnOnce();
    const debugOnce = (key: string, message: string): void => {
      if (debugged.has(key)) return;
      debugged.add(key);
      printDebug(message);
    };

    const impl: BlockModuleImpl = {
      apply(row, _ctx, { candidate }) {
        if (!candidate.className) {
          row.placementConditions = [];
          return;
        }
        try {
          const result = parser.parse(candidate.className, candidate.blockId, candidate.field);
          const fallback = familyFallback(candidate.className, sources);
          if (fallback && (result.complex || ALWAYS_FALLBACK.has(candidate.className))) {
            row.placementConditions = fallback;
            return;
          }
          if (result.complex) {
            debugOnce(
              `placement-conditions:${candidate.className}`,
              `block.placement-conditions: ${candidate.className} placement conditions could not be fully parsed`,
            );
          }
          row.placementConditions = result.conditions;
        } catch (error) {
          warnOnce(
            `placement-conditions:${candidate.className}`,
            `block.placement-conditions: ${candidate.className} placement conditions failed (${
              error instanceof Error ? error.message : String(error)
            })`,
          );
          row.placementConditions = null;
        }
      },
    };
    return impl;
  },
};

/**
 * Classes that inherit a placement predicate, plus their superclass chain for method lookup.
 * Subclasses are included so constructor-resolved fields (growthDirection and friends) are available.
 */
function placementClassRefs(zip: Jar): ClassRef[] {
  const hierarchy = getClassHierarchy(zip, BLOCK_PREFIX);
  const entries = hierarchy.entries();
  const declarers = new Set<string>();
  const fieldDeclarers = new Set<string>();
  for (const [name, header] of entries) {
    if (!header.methodNames.has("canSurvive") && !header.methodNames.has("mayPlaceOn")) continue;
    // BlockBehaviour's default applies to every block; its subclasses resolve no fields.
    if (name.startsWith(`${BLOCK_PREFIX}state/`)) continue;
    declarers.add(name);
    // Only a predicate that reads instance fields can depend on a subclass constructor.
    if (header.fields.some(field => (field.access & 0x0008) === 0)) fieldDeclarers.add(name);
  }

  const refs = new Map<string, ClassRef>();
  for (const [name] of entries) {
    if (!declarers.has(name) && !inheritsPredicate(name, hierarchy, fieldDeclarers)) continue;
    let current: string | null = name;
    while (current && current.startsWith(BLOCK_PREFIX)) {
      refs.set(current, { key: current, names: [current] });
      current = hierarchy.superClass(current);
    }
  }
  return [...refs.values()];
}

function inheritsPredicate(name: string, hierarchy: ClassHierarchy, declarers: Set<string>): boolean {
  let current: string | null = name;
  for (let depth = 0; depth < 16 && current; depth++) {
    if (declarers.has(current)) return true;
    current = hierarchy.superClass(current);
  }
  return false;
}

/** Fallbacks used even when the parser returns a partial formula, which CNF can make look complete. */
const ALWAYS_FALLBACK = new Set(["MushroomBlock"]);

/**
 * Coarse summaries for block families whose predicate cannot be summarized yet.
 * These drop the source's per-face/edge-case bookkeeping on purpose.
 */
const FAMILY_FALLBACKS: Record<string, PlacementTerm[][]> = {
  MultifaceBlock: [[{ relation: "attached", predicate: "full" }]],
  MultifaceSpreadeableBlock: [[{ relation: "attached", predicate: "full" }]],
  VineBlock: [[{ relation: "attached", predicate: "full" }]],
  ChorusPlantBlock: [
    [
      { relation: "below", predicate: "self" },
      { relation: "below", predicate: "tag=minecraft:supports_chorus_plant" },
      { relation: "sides", predicate: "self" },
    ],
  ],
  ChorusFlowerBlock: [
    [
      { relation: "below", predicate: "block=minecraft:chorus_plant" },
      { relation: "below", predicate: "tag=minecraft:supports_chorus_flower" },
      { relation: "sides", predicate: "block=minecraft:chorus_plant" },
    ],
  ],
  ScaffoldingBlock: [
    [{ relation: "below", predicate: "block=minecraft:scaffolding" }],
    [{ relation: "below", predicate: "topFaceFull" }],
    [{ relation: "sides", predicate: "block=minecraft:scaffolding" }],
  ],
  MushroomBlock: [
    [{ relation: "below", predicate: "tag=minecraft:overrides_mushroom_light_requirement" }],
    [{ predicate: "light<13" }, { relation: "below", predicate: "solidRender" }],
  ],
};

export function familyFallback(className: string, sources: ClassSources): PlacementConditions | null {
  let current: string | null | undefined = sources.internalName(className);
  for (let depth = 0; current && depth < 12; depth++) {
    const fallback = FAMILY_FALLBACKS[current.split("/").pop() ?? ""];
    if (fallback) return fallback;
    current = sources.header(current)?.superClass ?? null;
  }
  return null;
}

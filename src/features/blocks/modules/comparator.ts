import { getClassHierarchy, type ClassHierarchy } from "#core/classfile";
import { parseJavaSource } from "#core/java";
import type { ClassRef, FeatureModule } from "#core/pipeline/module";
import type { Jar } from "#core/zip";
import { parseComparatorOutput } from "#features/blocks/parsers/comparator-output";
import { createConstantResolver } from "#features/blocks/parsers/constants";
import { createBlockSchemaResolver } from "#features/blocks/registry";
import { createSources } from "#features/blocks/shapes/sources";
import type { BlockModuleImpl } from "#features/blocks/types";
import type { BlockData, ComparatorOutputValue } from "#types/block";

const BLOCK_PREFIX = "net/minecraft/world/level/block/";
const CAKE_BLOCK = `${BLOCK_PREFIX}CakeBlock`;
/** Resolves property names such as `BlockStateProperties.LEVEL_COMPOSTER` in state schemas. */
const BLOCK_STATE_PROPERTIES = `${BLOCK_PREFIX}state/properties/BlockStateProperties`;

export const comparatorModule: FeatureModule<BlockData> = {
  id: "block.comparator",
  group: "block",
  properties: ["comparatorOutput"],
  requires: ["block.registry"],
  classes: ({ zip }) => comparatorClassRefs(zip),
  create(moduleCtx) {
    const blocksSource = moduleCtx.source("blocks");
    const blocksTree = blocksSource ? parseJavaSource(blocksSource) : undefined;
    const sources = createSources(moduleCtx);
    const constants = createConstantResolver({ CakeBlock: sources.source(CAKE_BLOCK) });
    const schemaFor = createBlockSchemaResolver(sources, blocksTree);
    const results = new Map<string, ComparatorOutputValue | null>();

    const impl: BlockModuleImpl = {
      apply(row, ctx, state) {
        const className = state.candidate.className;
        if (!className) {
          row.comparatorOutput = null;
          return;
        }
        let result = results.get(className);
        if (result === undefined) {
          result = parseComparatorOutput(className, {
            sources,
            constants,
            blocksTree,
            schema: schemaFor(state.declaration),
            superClass: name => ctx.classHierarchy.superClass(name),
          });
          results.set(className, result);
        }
        row.comparatorOutput = result;
      },
    };
    return impl;
  },
};

/** Classes declaring either analog output method, plus their block-package ancestors. */
function comparatorClassNames(hierarchy: ClassHierarchy): string[] {
  const names = new Set<string>();
  for (const [name] of hierarchy.entries()) {
    if (
      !hierarchy.overridesMethod(name, "hasAnalogOutputSignal") &&
      !hierarchy.overridesMethod(name, "getAnalogOutputSignal")
    ) {
      continue;
    }
    let current: string | null = name;
    while (current && current.startsWith(BLOCK_PREFIX)) {
      names.add(current);
      current = hierarchy.superClass(current);
    }
  }
  return [...names];
}

function comparatorClassRefs(zip: Jar): ClassRef[] {
  const refs = new Map<string, ClassRef>();
  for (const name of comparatorClassNames(getClassHierarchy(zip, BLOCK_PREFIX))) {
    if (!zip.getEntry(`${name}.class`)) continue;
    refs.set(name, { key: name, names: [name] });
  }
  if (zip.getEntry(`${BLOCK_STATE_PROPERTIES}.class`)) {
    refs.set(BLOCK_STATE_PROPERTIES, { key: BLOCK_STATE_PROPERTIES, names: [BLOCK_STATE_PROPERTIES], optional: true });
  }
  return [...refs.values()];
}

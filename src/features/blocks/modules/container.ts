import { getClassHierarchy } from "#core/classfile";
import type { ClassRef, FeatureModule } from "#core/pipeline/module";
import type { Jar } from "#core/zip";
import { isContainerBlock } from "#features/blocks/parsers/containers";
import type { BlockModuleImpl } from "#features/blocks/types";
import type { BlockData } from "#types/block";

const BLOCK_PREFIX = "net/minecraft/world/level/block/";

export const blockContainerModule: FeatureModule<BlockData> = {
  id: "block.container",
  group: "block",
  properties: ["hasContainer"],
  classes: ({ zip }) => newBlockEntityClassRefs(zip),
  create(ctx) {
    const results = new Map<string, boolean>();
    const impl: BlockModuleImpl = {
      apply(row, _ctx, { candidate }) {
        const className = candidate.className;
        if (className === null) {
          row.hasContainer = false;
          return;
        }
        let result = results.get(className);
        if (result === undefined) {
          const internal = ctx.classHierarchy.internalName(className);
          result = internal !== undefined && isContainerBlock(ctx.classHierarchy, name => ctx.source(name), internal);
          results.set(className, result);
        }
        row.hasContainer = result;
      },
    };
    return impl;
  },
};

/** Classes declaring `newBlockEntity`, so the created block entity class can be read from source. */
function newBlockEntityClassRefs(zip: Jar): ClassRef[] {
  const refs: ClassRef[] = [];
  for (const [name, info] of getClassHierarchy(zip, BLOCK_PREFIX).entries()) {
    if (!info.methodNames.has("newBlockEntity")) continue;
    if (!zip.getEntry(`${name}.class`)) continue;
    refs.push({ key: name, names: [name] });
  }
  return refs;
}

import { getClassHierarchy } from "#core/classfile";
import { rangeSet } from "#core/number-set";
import type { ClassRef, FeatureModule, ModuleContext } from "#core/pipeline/module";
import type { Jar } from "#core/zip";
import { parseExperienceClass, parseExperienceDrop } from "#features/blocks/parsers/experience";
import { createSources } from "#features/blocks/shapes/sources";
import type { ClassSources } from "#features/blocks/shapes/state";
import type { BlockModuleImpl } from "#features/blocks/types";
import type { BlockData, NumberRange } from "#types/block";

const BLOCK_PREFIX = "net/minecraft/world/level/block/";
const BLOCK_CLASS = `${BLOCK_PREFIX}Block`;
const BLOCK_BEHAVIOUR = `${BLOCK_PREFIX}state/BlockBehaviour`;
const DROP_EXPERIENCE_BLOCK = `${BLOCK_PREFIX}DropExperienceBlock`;

export const experienceModule: FeatureModule<BlockData> = {
  id: "block.experience",
  group: "block",
  properties: ["xpDrop"],
  classes: ({ zip }) => experienceClassRefs(zip),
  create(moduleCtx) {
    const sources = createSources(moduleCtx);
    const relevant = new Set(experienceClassRefs(moduleCtx.zip).map(ref => ref.key));
    const isDropExperienceBlock = (typeName: string): boolean => {
      if (typeName === "DropExperienceBlock") return true;
      const internal = sources.internalName(typeName);
      return internal !== undefined && moduleCtx.classHierarchy.extendsClass(internal, DROP_EXPERIENCE_BLOCK);
    };
    const impl: BlockModuleImpl = {
      apply(row, ctx, { candidate }) {
        const internal = candidate.className ? sources.internalName(candidate.className) : undefined;
        row.xpDrop = rangeSet(
          parseExperienceDrop(candidate.field, isDropExperienceBlock) ??
            classExperience(internal, relevant, ctx, sources) ??
            0,
        );
      },
    };
    return impl;
  },
};

function classExperience(
  internal: string | undefined,
  relevant: ReadonlySet<string>,
  ctx: ModuleContext,
  sources: ClassSources,
): number | NumberRange | null {
  for (let current = internal ?? null; current; current = ctx.classHierarchy.superClass(current)) {
    if (!relevant.has(current)) continue;
    const source = sources.source(current);
    if (!source) continue;
    const range = parseExperienceClass(source);
    if (range !== null) return range;
  }
  return null;
}

/** Block classes whose XP is not a direct DropExperienceBlock construction in Blocks.java. */
function experienceClassRefs(zip: Jar): ClassRef[] {
  const hierarchy = getClassHierarchy(zip, BLOCK_PREFIX);
  const refs = new Map<string, ClassRef>();
  for (const [name, header] of hierarchy.entries()) {
    if (name === BLOCK_CLASS || name === BLOCK_BEHAVIOUR || name === DROP_EXPERIENCE_BLOCK) continue;
    if (!header.methodNames.has("spawnAfterBreak") && !hierarchy.extendsClass(name, DROP_EXPERIENCE_BLOCK)) continue;
    refs.set(name, { key: name, names: [name] });
  }
  return [...refs.values()];
}

import { getClassHierarchy } from "#core/classfile";
import type { ClassRef, FeatureModule, ModuleContext } from "#core/pipeline/module";
import type { Jar } from "#core/zip";

const ENTITY_PREFIX = "net/minecraft/world/entity/";
const LIVING_ENTITY = "net/minecraft/world/entity/LivingEntity";

/** Shared decompiled sources for every entity module that reads a living entity class. */
export const entityClassModule: FeatureModule<any> = {
  id: "shared.entity-classes",
  group: "shared",
  properties: [],
  classes: ({ zip }) => livingEntityClassRefs(zip),
  create: () => ({}),
};

function livingEntityClassRefs(zip: Jar): ClassRef[] {
  const hierarchy = getClassHierarchy(zip, ENTITY_PREFIX);
  return hierarchy
    .entries()
    .map(([name]) => name)
    .filter(name => hierarchy.extendsClass(name, LIVING_ENTITY))
    .map(name => ({ key: entityClassKey(name), names: [name] }));
}

function entityClassKey(internalName: string): string {
  return `entityClass:${internalName}`;
}

/** Reads the decompiled source of an entity class through the module context. */
export function createEntitySource(ctx: ModuleContext): (internalName: string) => string | undefined {
  return internalName => ctx.source(entityClassKey(internalName));
}

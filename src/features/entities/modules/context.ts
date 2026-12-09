import type { ClassHierarchy } from "#core/classfile";
import type { ModuleContext } from "#core/pipeline/module";
import { alwaysReturnsFalse } from "#features/entities/parsers/behavior";
import type { EntityRegistryData } from "#features/entities/types";
import { createEntitySource } from "#features/shared/entity-classes";
import type { EntityTagData } from "#features/shared/entity-tags";

const LIVING_ENTITY = "net/minecraft/world/entity/LivingEntity";

interface EntityModuleContext {
  hierarchy: ClassHierarchy;
  tags: EntityTagData;
  sourceOf: (internalName: string) => string | undefined;
  living(internal: string | null): boolean;
  pushable(internal: string | null): boolean;
}

/** Registry data and the class checks shared by the entity trait modules. */
export function createEntityModuleContext(ctx: ModuleContext): EntityModuleContext {
  const { hierarchy } = ctx.data<EntityRegistryData>("entity.registry");
  const tags = ctx.data<EntityTagData>("shared.entity-tags");
  const sourceOf = createEntitySource(ctx);
  return {
    hierarchy,
    tags,
    sourceOf,
    living: internal => internal !== null && hierarchy.extendsClass(internal, LIVING_ENTITY),
    pushable: internal => internal !== null && isPushable(hierarchy, sourceOf, internal),
  };
}

/** False when the nearest isPushable() override always returns false; other overrides stay true. */
function isPushable(
  hierarchy: ClassHierarchy,
  sourceOf: (internalName: string) => string | undefined,
  internal: string,
): boolean {
  for (
    let current: string | null = internal;
    current && current !== LIVING_ENTITY;
    current = hierarchy.superClass(current)
  ) {
    if (!hierarchy.methodNames(current)?.has("isPushable")) continue;
    const source = sourceOf(current);
    return !(source && alwaysReturnsFalse(source, "isPushable"));
  }
  return true;
}

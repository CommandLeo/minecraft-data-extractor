import type { ClassHierarchy } from "#core/classfile";
import { findMethodDeclaration, parseJavaSource, typeBaseName } from "#core/java";

const CONTAINER = "net/minecraft/world/Container";
const WORLDLY_CONTAINER_HOLDER = "net/minecraft/world/WorldlyContainerHolder";

/** Decompiled source by internal class name. */
type ClassSource = (internalName: string) => string | undefined;

/** Block entity class created by `newBlockEntity`, which may be declared on a superclass. */
export function blockEntityClass(hierarchy: ClassHierarchy, source: ClassSource, blockClass: string): string | null {
  let current: string | null = blockClass;
  while (current && !hierarchy.methodNames(current)?.has("newBlockEntity")) {
    current = hierarchy.superClass(current);
  }
  if (!current) return null;
  const text = source(current);
  if (!text) return null;
  const method = findMethodDeclaration(parseJavaSource(text), "newBlockEntity");
  const creation = method?.descendantsOfType("object_creation_expression")[0];
  const type = creation?.childForFieldName("type");
  return type ? (hierarchy.internalName(typeBaseName(type)) ?? null) : null;
}

/** Vanilla `HopperBlockEntity.getBlockContainer`: a holder block, or a block entity that is a Container. */
export function isContainerBlock(hierarchy: ClassHierarchy, source: ClassSource, blockClass: string): boolean {
  if (hierarchy.implementsInterface(blockClass, WORLDLY_CONTAINER_HOLDER)) return true;
  const entityClass = blockEntityClass(hierarchy, source, blockClass);
  return entityClass !== null && hierarchy.implementsInterface(entityClass, CONTAINER);
}

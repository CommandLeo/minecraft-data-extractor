import type { ClassHierarchy } from "#core/classfile";
import { getMethodArguments, getNumberLiteral, parseJavaSource, typeArguments, typeBaseName } from "#core/java";
import type { ClassRef } from "#core/pipeline/module";
import type { Jar } from "#core/zip";

interface ParsedEntityType {
  /** Pure id without the minecraft: namespace. */
  id: string;
  fieldName: string;
  implClass: string;
  width: number;
  height: number;
  eyeHeight: number;
  category: string;
  fireImmune: boolean;
  summonable: boolean;
  savedOnReload: boolean;
  /** Block tag names from `.immuneTo(BlockTags.X)`, without the minecraft: namespace. */
  hazardTags: string[];
}

export function parseEntityTypes(
  source: string,
  entityIds: Map<string, string>,
  tagIds: Map<string, string>,
): ParsedEntityType[] {
  const tree = parseJavaSource(source);
  const types: ParsedEntityType[] = [];

  for (const field of tree.rootNode.descendantsOfType("field_declaration")) {
    const type = field.childForFieldName("type");
    if (!type || typeBaseName(type) !== "EntityType") continue;
    const generic = typeArguments(type)[0];
    const genericImpl = generic ? typeBaseName(generic) : null;
    if (!genericImpl) continue;

    const declarator = field.namedChildren.find(child => child.type === "variable_declarator");
    const fieldName = declarator?.childForFieldName("name")?.text;
    const value = declarator?.childForFieldName("value");
    if (!fieldName || !value || value.type !== "method_invocation") continue;
    if (value.childForFieldName("name")?.text !== "register") continue;

    const args = getMethodArguments(value);
    const id = entityTypeId(args[0], entityIds);
    if (!id) continue;

    const builder = args[1];
    const dimensions = parseDimensions(builder);
    if (!dimensions) continue;

    types.push({
      id,
      fieldName,
      implClass: builderImplClass(builder) ?? genericImpl,
      width: dimensions.width,
      height: dimensions.height,
      eyeHeight: dimensions.eyeHeight,
      category: builderCategory(builder),
      ...builderFlags(builder, tagIds),
    });
  }

  return types;
}

function entityTypeId(
  node: ReturnType<typeof getMethodArguments>[number] | undefined,
  ids: Map<string, string>,
): string | null {
  if (!node) return null;
  if (node.type === "string_literal") return node.text.slice(1, -1);
  const access = node.type === "field_access" ? node : node.descendantsOfType("field_access")[0];
  const object = access?.childForFieldName("object")?.text;
  const field = access?.childForFieldName("field")?.text;
  if (object !== "EntityTypeIds" || !field) return null;
  const id = ids.get(field);
  if (!id) throw new Error(`Missing EntityTypeIds.${field}`);
  return id;
}

function builderImplClass(builder: ReturnType<typeof getMethodArguments>[number] | undefined): string | null {
  if (!builder) return null;
  for (const call of builder.descendantsOfType("method_invocation")) {
    const name = call.childForFieldName("name")?.text;
    if (name !== "of" && name !== "createNothing") continue;
    const first = getMethodArguments(call)[0];
    if (!first) continue;
    if (first.type === "method_reference") {
      const target = first.namedChildren[0];
      if (!target) return null;
      return target.type === "field_access" ? (target.childForFieldName("field")?.text ?? null) : typeBaseName(target);
    }
    if (first.type === "lambda_expression") {
      const creation = first.descendantsOfType("object_creation_expression")[0];
      const type = creation?.childForFieldName("type");
      return type ? typeBaseName(type) : null;
    }
  }
  return null;
}

function builderCategory(builder: ReturnType<typeof getMethodArguments>[number] | undefined): string {
  if (!builder) return "misc";
  for (const access of builder.descendantsOfType("field_access")) {
    if (access.childForFieldName("object")?.text !== "MobCategory") continue;
    const field = access.childForFieldName("field")?.text;
    if (field) return field.toLowerCase();
  }
  return "misc";
}

function builderFlags(
  builder: ReturnType<typeof getMethodArguments>[number] | undefined,
  tagIds: Map<string, string>,
): {
  fireImmune: boolean;
  summonable: boolean;
  savedOnReload: boolean;
  hazardTags: string[];
} {
  if (!builder) return { fireImmune: false, summonable: true, savedOnReload: true, hazardTags: [] };
  const calls = [
    ...(builder.type === "method_invocation" ? [builder] : []),
    ...builder.descendantsOfType("method_invocation"),
  ];
  const names = new Set(calls.map(call => call.childForFieldName("name")?.text));
  const hazardTags: string[] = [];

  for (const call of calls) {
    if (call.childForFieldName("name")?.text !== "immuneTo") continue;
    const arg = getMethodArguments(call)[0];
    const access = arg?.type === "field_access" ? arg : arg?.descendantsOfType("field_access")[0];
    if (access?.childForFieldName("object")?.text !== "BlockTags") continue;
    const field = access.childForFieldName("field")?.text;
    if (!field) continue;
    const tag = tagIds.get(field);
    if (!tag) throw new Error(`Missing BlockTags.${field}`);
    hazardTags.push(tag);
  }

  return {
    fireImmune: names.has("fireImmune"),
    summonable: !names.has("noSummon"),
    savedOnReload: !names.has("noSave"),
    hazardTags,
  };
}

function parseDimensions(
  builder: ReturnType<typeof getMethodArguments>[number] | undefined,
): { width: number; height: number; eyeHeight: number } | null {
  if (!builder) return null;
  let width: number | null = null;
  let height: number | null = null;
  let eyeHeight: number | null = null;

  for (const call of builder.descendantsOfType("method_invocation")) {
    const name = call.childForFieldName("name")?.text;
    const args = getMethodArguments(call);
    if (name === "sized") {
      width = getNumberLiteral(args[0]);
      height = getNumberLiteral(args[1]);
    } else if (name === "eyeHeight") {
      eyeHeight = getNumberLiteral(args[0]);
    }
  }

  if (width === null || height === null) return null;
  return {
    width: round(width),
    height: round(height),
    eyeHeight: round(eyeHeight ?? height * 0.85),
  };
}

/** Resolves top-level and nested entity classes (for example Display.BlockDisplay). */
export function resolveEntityInternalName(hierarchy: ClassHierarchy, zip: Jar, className: string): string | null {
  const direct = hierarchy.internalName(className);
  if (direct) return direct;

  const suffix = `/${className.replaceAll(".", "$")}.class`;
  const nestedSuffix = `$${className}.class`;
  const entry = zip
    .getEntries()
    .find(
      candidate =>
        candidate.entryName.startsWith("net/minecraft/world/entity/") &&
        (candidate.entryName.endsWith(suffix) || candidate.entryName.endsWith(nestedSuffix)),
    );
  return entry ? entry.entryName.slice(0, -".class".length) : null;
}

export function round(value: number): number {
  return Math.round(value * 1e6) / 1e6;
}

export function entityRegistryClassRefs(): ClassRef[] {
  return [
    {
      key: "entityTypes",
      names: ["net/minecraft/world/entity/EntityTypes", "net/minecraft/world/entity/EntityType"],
    },
    { key: "entityTypeIds", names: ["net/minecraft/world/entity/EntityTypeIds"] },
    { key: "attributes", names: ["net/minecraft/world/entity/ai/attributes/Attributes"] },
    {
      key: "defaultAttributes",
      names: ["net/minecraft/world/entity/ai/attributes/DefaultAttributes"],
      optional: true,
    },
  ];
}

/** Finds the class that declares methodName, starting at className and walking superclasses. */
export function findMethodOwner(hierarchy: ClassHierarchy, className: string, methodName: string): string | null {
  for (let current: string | null = className; current; current = hierarchy.superClass(current)) {
    if (hierarchy.methodNames(current)?.has(methodName)) return current;
  }
  return null;
}

export function resolveEntityDisplayName(id: string, lang: Record<string, string>): string {
  const name = lang[`entity.minecraft.${id}`];
  if (!name) throw new Error(`Entity ${id} has no display name`);
  return name;
}

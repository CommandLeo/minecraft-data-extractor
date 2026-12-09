import type Parser from "tree-sitter";

import { findFieldAccess, getMethodArguments, parseJavaSource, stringValue } from "#core/java";

interface SulfurCubeArchetypeMapping {
  tagId: string;
  archetypeId: string;
}

/** Maps the item tags used by SulfurCubeArchetypes to their code-defined archetype ids. */
export function parseSulfurCubeArchetypeMappings(
  itemTagsSource: string | undefined,
  archetypesSource: string | undefined,
): SulfurCubeArchetypeMapping[] {
  if (!itemTagsSource || !archetypesSource) return [];

  const tagBindings = new Map<string, string>();
  const itemTagsTree = parseJavaSource(itemTagsSource);
  for (const field of itemTagsTree.rootNode.descendantsOfType("field_declaration")) {
    const declarator = field.namedChildren.find(c => c.type === "variable_declarator");
    const name = declarator?.childForFieldName("name")?.text;
    if (!name?.startsWith("SULFUR_CUBE_ARCHETYPE_")) continue;
    const bound = stringValue(declarator?.childForFieldName("value")?.descendantsOfType("string_literal")[0]);
    if (bound) tagBindings.set(name, `minecraft:${bound}`);
  }

  const archetypeIds = new Map<string, string>();
  const archetypesTree = parseJavaSource(archetypesSource);
  for (const field of archetypesTree.rootNode.descendantsOfType("field_declaration")) {
    const declarator = field.namedChildren.find(c => c.type === "variable_declarator");
    const name = declarator?.childForFieldName("name")?.text;
    const value = declarator?.childForFieldName("value");
    const key = value?.type === "method_invocation" ? value : value?.descendantsOfType("method_invocation")[0];
    if (!name || key?.childForFieldName("name")?.text !== "createKey") continue;
    const id = stringValue(key.descendantsOfType("string_literal")[0]);
    if (id) archetypeIds.set(name, `minecraft:${id}`);
  }

  const mappings: SulfurCubeArchetypeMapping[] = [];
  for (const invocation of archetypesTree.rootNode.descendantsOfType("method_invocation")) {
    if (invocation.childForFieldName("name")?.text !== "register") continue;
    const args = getMethodArguments(invocation);
    const archetypeConstant = args[1]?.text;
    const tagConstant = findFieldAccess(args[2] ?? null, "ItemTags")?.field;
    if (!archetypeConstant || !tagConstant) continue;
    const tagId = tagBindings.get(tagConstant);
    const archetypeId = archetypeIds.get(archetypeConstant);
    if (tagId && archetypeId) mappings.push({ tagId, archetypeId });
  }
  return mappings;
}

/** Picks the first matching archetype in code registration order. */
export function pickSulfurCubeArchetype(itemTags: string[], mappings: SulfurCubeArchetypeMapping[]): string | null {
  const tags = new Set(itemTags);
  for (const mapping of mappings) {
    if (tags.has(mapping.tagId)) return mapping.archetypeId;
  }
  return null;
}

export function entityTypeIdsFromArgs(args: Parser.SyntaxNode[], ids: Map<string, string>): string[] {
  const result: string[] = [];
  for (const arg of args) {
    const access = findFieldAccess(arg, "EntityTypeIds");
    if (!access) throw new Error(`Unsupported entity type reference ${arg.text}`);
    const id = ids.get(access.field);
    if (!id) throw new Error(`Missing EntityTypeIds.${access.field}`);
    result.push(`minecraft:${id}`);
  }
  return [...new Set(result)];
}

export function isExplosionDamageResistant(args: Parser.SyntaxNode[]): boolean {
  return (
    findFieldAccess(args[0] ?? null, "DataComponents")?.field === "DAMAGE_RESISTANT" &&
    (args[1]?.text.includes("IS_EXPLOSION") ?? false)
  );
}

export function isWaypointHideComponent(args: Parser.SyntaxNode[]): boolean {
  const component = findFieldAccess(args[0] ?? null, "DataComponents")?.field;
  const value = args[1]?.text ?? "";
  return (
    component === "ATTRIBUTE_MODIFIERS" &&
    value.includes("WAYPOINT_TRANSMIT_RANGE") &&
    (value.includes("-1.0") || value.includes("HIDE"))
  );
}

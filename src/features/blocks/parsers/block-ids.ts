import { getMethodArguments, getVariableDeclarator, parseJavaSource, typeBaseName } from "#core/java";
import { findBlockId } from "#features/blocks/registry";

import type { BlockIdConstants } from "./block-id-constants.ts";

/** Field name to block id for Blocks.java, including ids registered through BlockItemIds. */
export function parseBlockFieldIds(source: string | undefined, constants: BlockIdConstants): Map<string, string> {
  const ids = new Map<string, string>();
  if (!source) return ids;

  const tree = parseJavaSource(source);
  for (const field of tree.rootNode.descendantsOfType("field_declaration")) {
    const type = field.childForFieldName("type");
    if (!type || typeBaseName(type) !== "Block") continue;
    const declarator = getVariableDeclarator(field);
    if (!declarator) continue;
    const args = declarator.value.type === "method_invocation" ? getMethodArguments(declarator.value) : [];
    const id = findBlockId(args, constants);
    if (!id) throw new Error(`Blocks.${declarator.name} has no block id constant`);
    ids.set(declarator.name, id);
  }
  return ids;
}

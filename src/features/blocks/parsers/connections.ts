import { getFieldAccess, getMethodArguments, parseJavaSource, typeBaseName } from "#core/java";

import type { BlockIdConstants } from "./block-id-constants.ts";
import { parseBlockFieldIds } from "./block-ids.ts";

interface ConnectionExceptionData {
  classes: string[];
  blocks: string[];
  tags: string[];
}

/** Reads the class, block and tag checks in Block.isExceptionForConnection(). */
export function parseConnectionExceptions(
  blockSource: string | undefined,
  blocksSource: string | undefined,
  blockIds: BlockIdConstants,
  tagIds: Map<string, string>,
): ConnectionExceptionData | null {
  const classes = new Set<string>();
  const blocks = new Set<string>();
  const tags = new Set<string>();
  if (!blockSource) return null;

  const tree = parseJavaSource(blockSource);
  const method = tree.rootNode
    .descendantsOfType("method_declaration")
    .find(node => node.childForFieldName("name")?.text === "isExceptionForConnection");
  const body = method?.childForFieldName("body");
  if (!body) return null;

  const fields = parseBlockFieldIds(blocksSource, blockIds);
  for (const expression of body.descendantsOfType("instanceof_expression")) {
    const type = expression.namedChildren.find(
      child => child.type === "type_identifier" || child.type === "scoped_type_identifier",
    );
    if (type) classes.add(typeBaseName(type));
  }
  for (const call of body.descendantsOfType("method_invocation")) {
    if (call.childForFieldName("name")?.text !== "is") continue;
    const access = getFieldAccess(getMethodArguments(call)[0]);
    if (!access) continue;
    if (access.object === "Blocks") {
      const id = fields.get(access.field);
      if (!id) throw new Error(`Missing Blocks.${access.field}`);
      blocks.add(id);
    } else if (access.object === "BlockTags") {
      const tag = tagIds.get(access.field);
      if (!tag) throw new Error(`Missing BlockTags.${access.field}`);
      tags.add(`minecraft:${tag}`);
    }
  }

  return { classes: [...classes], blocks: [...blocks], tags: [...tags] };
}

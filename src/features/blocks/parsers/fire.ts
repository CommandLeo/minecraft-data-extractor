import type Parser from "tree-sitter";

import { findMethodBody, getFieldAccess, getMethodArguments, getNumberLiteral, parseJavaSource } from "#core/java";
import { colorVariants } from "#core/variants";

import type { BlockIdConstants } from "./block-id-constants.ts";
import { parseBlockFieldIds } from "./block-ids.ts";

interface FireOdds {
  igniteOdds: number;
  burnOdds: number;
}

/** Reads the per-block values registered in FireBlock.bootStrap(). */
export function parseFireOdds(
  fireSource: string | undefined,
  blocksSource: string | undefined,
  colors: readonly string[],
  blockIds: BlockIdConstants,
): Map<string, FireOdds> {
  const odds = new Map<string, FireOdds>();
  if (!fireSource) return odds;

  const body = findMethodBody(parseJavaSource(fireSource), ["bootStrap", "bootstrap"]);
  if (!body) return odds;

  const fields = parseBlockFieldIds(blocksSource, blockIds);
  for (const call of body.descendantsOfType("method_invocation")) {
    if (call.childForFieldName("name")?.text !== "setFlammable") continue;
    const access = getFieldAccess(getMethodArguments(call)[0]);
    if (access?.object !== "Blocks") continue;
    const value = readOdds(call);
    if (!value) continue;
    const id = fields.get(access.field);
    if (!id) throw new Error(`Missing Blocks.${access.field}`);
    odds.set(id, value);
  }

  // Collections register all color variants at once: Blocks.WOOL.forEach(...).
  // shortcut: only ColorCollection fields are expanded; add weathering support if those become flammable.
  for (const call of body.descendantsOfType("method_invocation")) {
    if (call.childForFieldName("name")?.text !== "forEach") continue;
    const access = getFieldAccess(call.childForFieldName("object"));
    if (access?.object !== "Blocks") continue;
    const inner = call
      .descendantsOfType("method_invocation")
      .find(node => node.childForFieldName("name")?.text === "setFlammable");
    if (!inner) continue;
    const value = readOdds(inner);
    if (!value) continue;
    const baseId = blockIds.itemIds.get(access.field);
    if (!baseId) throw new Error(`Missing BlockItemIds.${access.field}`);
    for (const { id } of colorVariants(baseId, [...colors])) odds.set(id, value);
  }

  return odds;
}

function readOdds(call: Parser.SyntaxNode): FireOdds | null {
  const args = getMethodArguments(call);
  const igniteOdds = getNumberLiteral(args[1]);
  const burnOdds = getNumberLiteral(args[2]);
  if (igniteOdds === null || burnOdds === null) return null;
  return { igniteOdds, burnOdds };
}

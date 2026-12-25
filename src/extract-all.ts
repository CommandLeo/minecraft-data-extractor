import type { ExtractAllResult, ExtractOptions } from "#types/extract";

import { extract } from "./extract.ts";

/** @deprecated Use `extract(["blocks", "items", "entities", "mapColors"])` instead. */
// fallow-ignore-next-line deprecated-export-in-use
export async function extractAll(options: ExtractOptions = {}): Promise<ExtractAllResult> {
  const { version, data } = await extract(["blocks", "items", "entities", "mapColors"] as const, options);
  return { version, data };
}

import { parseStringFactoryIds } from "#features/shared/id-constants";

/** EntityTypeIds constant name to actual entity id. */
export function parseEntityTypeIds(source: string | undefined): Map<string, string> {
  return parseStringFactoryIds(source);
}

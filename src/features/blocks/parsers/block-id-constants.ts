import { parseBlockItemIds, parseStringFactoryIds } from "#features/shared/id-constants";

export interface BlockIdConstants {
  /** BlockItemIds constant name to block id. */
  itemIds: Map<string, string>;
  /** BlockIds constant name to block id. */
  ids: Map<string, string>;
}

/** Reads the actual block ids declared by BlockItemIds.java and BlockIds.java. */
export function parseBlockIdConstants(
  itemIdsSource: string | undefined,
  blockIdsSource: string | undefined,
): BlockIdConstants {
  return {
    itemIds: parseBlockItemIds(itemIdsSource).blocks,
    ids: parseStringFactoryIds(blockIdsSource),
  };
}

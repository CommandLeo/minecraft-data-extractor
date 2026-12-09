import type { LogLevel, LogMode } from "#core/log";
import type { BlockData } from "#types/block";
import type { EntityData } from "#types/entity";
import type { ItemData } from "#types/item";

export interface ExtractOptions {
  version?: string;
  /** Directory for cached JARs, language files and decompiled sources. Omit to stay in memory. */
  cacheDir?: string;
  outputPath?: string;
  lang?: string;
  /** Log mode. Library calls default to "off". */
  log?: LogMode;
  /** Minimum log level. Defaults to "info". */
  logLevel?: LogLevel;
  /** Suppress all log output. */
  silent?: boolean;
  /** Print logs as JSON lines instead of human-readable text. */
  json?: boolean;
  /** Keep the default `minecraft:` namespace on ids and tags in the output. */
  namespacedIds?: boolean;
  only?: string;
  enable?: string;
  disable?: string;
  listFeatures?: boolean;
}

export interface ExtractAllResult {
  version: string;
  data: {
    blocks: BlockData[];
    items: ItemData[];
    entities: EntityData[];
    mapColors: Record<string, string>;
  };
}

export interface ExtractResult<T> {
  version: string;
  data: T[];
  features: string[];
  skipped: Record<string, string>;
}

export interface FeatureInfo {
  id: string;
  group: string;
  writes: string[];
  requires: string[];
}

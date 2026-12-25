import type { LogLevel, LogMode } from "#core/log";
import type { BlockData } from "#types/block";
import type { EffectData } from "#types/effect";
import type { EntityData } from "#types/entity";
import type { ItemData } from "#types/item";
import type { PotionData } from "#types/potion";

export const EXTRACT_TARGETS = ["blocks", "items", "entities", "effects", "potions", "mapColors"] as const;

export type ExtractTarget = (typeof EXTRACT_TARGETS)[number];

export interface ExtractTargetMap {
  blocks: BlockData[];
  items: ItemData[];
  entities: EntityData[];
  effects: EffectData[];
  potions: PotionData[];
  mapColors: Record<string, string>;
}

export type ExtractSelectedData<T extends readonly ExtractTarget[]> = number extends T["length"]
  ? Partial<{ [K in T[number]]: ExtractTargetMap[K] }>
  : { [K in T[number]]: ExtractTargetMap[K] };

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

export interface ExtractNamesOptions {
  version?: string;
  /** Minecraft language codes, e.g. `["zh_cn", "it_it"]`. */
  langs: string[];
  cacheDir?: string;
  /** Restrict each listed domain to these ids; omitted domains are empty. */
  ids?: ExtractNamesIds;
  /** Logging options. Library calls default to "off". */
  log?: LogMode;
  logLevel?: LogLevel;
  silent?: boolean;
  json?: boolean;
}

export interface ExtractNamesIds {
  blocks?: string[];
  items?: string[];
  entities?: string[];
}

export interface LanguageNames {
  blocks: Record<string, string>;
  items: Record<string, string>;
  entities: Record<string, string>;
}

export interface ExtractNamesResult {
  version: string;
  languages: Record<string, LanguageNames>;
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

export interface ExtractManyResult<T extends readonly ExtractTarget[] = readonly ExtractTarget[]> {
  version: string;
  data: ExtractSelectedData<T>;
  features: string[];
  skipped: Record<string, string>;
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

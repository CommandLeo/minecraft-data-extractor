import { Command } from "commander";
import envPaths from "env-paths";

import type { ExtractTarget } from "#types/extract";

const CACHE_NAME = "minecraft-data";

const CLI_TARGETS: Record<string, ExtractTarget> = {
  blocks: "blocks",
  items: "items",
  entities: "entities",
  effects: "effects",
  potions: "potions",
  "map-colors": "mapColors",
};

export function parseExtractTargets(values: readonly string[]): ExtractTarget[] {
  const targets: ExtractTarget[] = [];
  for (const value of values) {
    const target = CLI_TARGETS[value];
    if (!target) {
      throw new Error(`Unknown extract target '${value}'. Known targets: ${Object.keys(CLI_TARGETS).join(", ")}`);
    }
    targets.push(target);
  }
  return targets;
}

export function userCacheDir(): string {
  return envPaths(CACHE_NAME, { suffix: "" }).cache;
}

export interface ExtractionCliOptions {
  minecraftVersion?: string;
  cacheDir?: string;
  cache: boolean;
  output?: string;
  lang: string;
  silent?: boolean;
  json?: boolean;
  namespacedIds?: boolean;
  debug?: boolean;
  only?: string;
  enable?: string;
  disable?: string;
  listFeatures?: boolean;
}

export function addExtractionOptions(command: Command): Command {
  return command
    .option(
      "-v, --minecraft-version <version>",
      'Minecraft version to download; "latest" resolves the latest release, "snapshot" the latest snapshot (default: latest release)',
    )
    .option(
      "-c, --cache-dir <path>",
      "Directory for cached JARs and decompiled classes (default: OS user cache directory)",
    )
    .option("--no-cache", "Keep the JAR, decompiled classes and language data in memory")
    .option("-o, --output <path>", "Output JSON file path (relative paths go to out/; no output by default)")
    .option("--lang <locale>", "Language used for block, item, entity, effect and potion names", "en_us")
    .option("--silent", "Suppress all log output")
    .option("--json", "Print logs as JSON lines (one object per line)")
    .option("--namespaced-ids", "Keep the minecraft: namespace on ids and tags in the output")
    .option("--debug", "Show debug log details")
    .option("--only <ids>", "Run only the listed features (comma separated, supports prefix.*)")
    .option("--enable <ids>", "Enable features in addition to the default set")
    .option("--disable <ids>", "Disable features and any features that depend on them")
    .option("--list-features", "List available features and exit");
}

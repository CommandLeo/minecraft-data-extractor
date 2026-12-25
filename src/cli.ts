#!/usr/bin/env node

import { createRequire } from "node:module";

import { Command } from "commander";

import { addExtractionOptions, parseExtractTargets, userCacheDir, type ExtractionCliOptions } from "#core/cli";
import { configureLogFromOptions, printErrorDetails, printStep, printWarning } from "#core/log";
import { formatDuration } from "#core/progress";
import { extractBlocks } from "#features/blocks/run";
import { extractEntities } from "#features/entities/run";
import { extractItems } from "#features/items/run";
import type { ExtractOptions } from "#types/extract";

import { extract } from "./extract.ts";

function toRunOptions(options: ExtractionCliOptions): ExtractOptions {
  return {
    version: options.minecraftVersion,
    cacheDir: options.cache ? (options.cacheDir ?? userCacheDir()) : undefined,
    outputPath: options.output,
    lang: options.lang,
    log: options.silent ? "off" : options.json ? "json" : "text",
    logLevel: options.debug ? "debug" : "info",
    silent: options.silent,
    json: options.json,
    namespacedIds: options.namespacedIds,
    only: options.only,
    enable: options.enable,
    disable: options.disable,
    listFeatures: options.listFeatures,
  };
}

async function runTimed(
  options: ExtractionCliOptions,
  run: (runOptions: ExtractOptions) => Promise<unknown>,
  deprecated?: string,
): Promise<void> {
  const runOptions = toRunOptions(options);
  if (deprecated) {
    configureLogFromOptions(runOptions);
    printWarning(deprecated);
  }
  const started = Date.now();
  await run(runOptions);
  if (!options.listFeatures) printStep("total", formatDuration(Date.now() - started));
}

export function createCli(): Command {
  const { version } = createRequire(import.meta.url)("../package.json") as { version: string };
  const program = new Command()
    .name("minecraft-data-extractor")
    .description("Extract Minecraft data from decompiled sources")
    .version(version);

  addExtractionOptions(
    program
      .command("extract")
      .description("Extract selected data types into one JSON file")
      .argument("<targets...>", "Data to extract: blocks, items, entities, effects, potions, map-colors"),
  ).action((targets: string[], options: ExtractionCliOptions) => {
    const parsed = parseExtractTargets(targets);
    return runTimed(options, runOptions => extract(parsed, runOptions));
  });

  addExtractionOptions(
    program
      .command("all")
      .description(
        "Deprecated: use `extract blocks items entities map-colors`. Extract block, item and entity data and map colors into one JSON file",
      ),
  ).action((options: ExtractionCliOptions) =>
    runTimed(
      options,
      runOptions => extract(["blocks", "items", "entities", "mapColors"] as const, runOptions),
      "`all` is deprecated; use `extract blocks items entities map-colors`",
    ),
  );

  addExtractionOptions(program.command("items").description("Deprecated: use `extract items`")).action(
    (options: ExtractionCliOptions) => runTimed(options, extractItems, "`items` is deprecated; use `extract items`"),
  );

  addExtractionOptions(program.command("blocks").description("Deprecated: use `extract blocks`")).action(
    (options: ExtractionCliOptions) => runTimed(options, extractBlocks, "`blocks` is deprecated; use `extract blocks`"),
  );

  addExtractionOptions(program.command("entities").description("Deprecated: use `extract entities`")).action(
    (options: ExtractionCliOptions) =>
      runTimed(options, extractEntities, "`entities` is deprecated; use `extract entities`"),
  );

  return program;
}

try {
  await createCli().parseAsync();
} catch (error) {
  printErrorDetails(error, true);
  process.exit(1);
}

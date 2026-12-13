#!/usr/bin/env node

import { createRequire } from "node:module";

import { Command } from "commander";

import { addExtractionOptions, userCacheDir, type ExtractionCliOptions } from "#core/cli";
import { printErrorDetails, printStep } from "#core/log";
import { formatDuration } from "#core/progress";
import { extractBlocks } from "#features/blocks/run";
import { extractEntities } from "#features/entities/run";
import { extractItems } from "#features/items/run";
import type { ExtractOptions } from "#types/extract";

import { extractAll } from "./extract-all.ts";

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
): Promise<void> {
  const started = Date.now();
  await run(toRunOptions(options));
  if (!options.listFeatures) printStep("total", formatDuration(Date.now() - started));
}

export function createCli(): Command {
  const { version } = createRequire(import.meta.url)("../package.json") as { version: string };
  const program = new Command()
    .name("minecraft-data-extractor")
    .description("Extract Minecraft item, block and entity data")
    .version(version);

  addExtractionOptions(
    program.command("all").description("Extract item, block and entity data into one JSON file"),
  ).action((options: ExtractionCliOptions) => runTimed(options, extractAll));

  addExtractionOptions(
    program.command("items").description("Extract item data from decompiled Minecraft sources"),
  ).action((options: ExtractionCliOptions) => runTimed(options, extractItems));

  addExtractionOptions(
    program.command("blocks").description("Extract block data from decompiled Minecraft sources"),
  ).action((options: ExtractionCliOptions) => runTimed(options, extractBlocks));

  addExtractionOptions(
    program.command("entities").description("Extract entity data from decompiled Minecraft sources"),
  ).action((options: ExtractionCliOptions) => runTimed(options, extractEntities));

  return program;
}

try {
  await createCli().parseAsync();
} catch (error) {
  printErrorDetails(error, true);
  process.exit(1);
}

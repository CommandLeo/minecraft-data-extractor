import { formatCount, printStep } from "#core/log";
import { blockDomain } from "#features/blocks/run";
import { effectDomain } from "#features/effects/run";
import { entityDomain } from "#features/entities/run";
import { itemDomain } from "#features/items/run";
import { potionDomain } from "#features/potions/run";
import { mapColorDomain } from "#features/shared/map-colors";
import type { ExtractManyResult, ExtractOptions, ExtractTarget } from "#types/extract";

import { resolveExtractTargets, runExtract, writeExtractOutput } from "./extract-core.ts";

const domains = [blockDomain, itemDomain, entityDomain, effectDomain, potionDomain, mapColorDomain];

const LABELS: Record<ExtractTarget, string> = {
  blocks: "blocks",
  items: "items",
  entities: "entities",
  effects: "effects",
  potions: "potions",
  mapColors: "colors",
};

export async function extract<const T extends readonly ExtractTarget[]>(
  targets: T,
  options: ExtractOptions = {},
): Promise<ExtractManyResult<T>> {
  const result = await runExtract(domains, targets, options);
  if (!options.listFeatures) {
    const resolved = resolveExtractTargets(targets);
    const data = result.data as Record<string, unknown>;
    const parts = resolved.map(target => {
      const value = data[target];
      const count =
        target === "mapColors" ? Object.keys(value as Record<string, string>).length : (value as unknown[]).length;
      return `${formatCount(count)} ${LABELS[target]}`;
    });
    printStep("result", `${parts.join(" · ")} · ${result.features.length} features`);
    writeExtractOutput(options, result.data, result.version);
  }
  return result;
}

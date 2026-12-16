import { configureLogFromOptions } from "#core/log";
import { resolveItemDisplayName } from "#features/items/parsers/item-id";
import { downloadLanguageMaps, normalizeLanguageCodes, resolveVersionId } from "#minecraft/downloader";
import type { ExtractNamesIds, ExtractNamesOptions, ExtractNamesResult, LanguageNames } from "#types/extract";

const PREFIXES: Record<string, keyof LanguageNames> = {
  "block.minecraft.": "blocks",
  "item.minecraft.": "items",
  "entity.minecraft.": "entities",
};
const ID_PATTERN = /^[a-z0-9_]+$/;

export function parseLanguageNames(lang: Record<string, string>): LanguageNames {
  const entries: Record<keyof LanguageNames, Array<[string, string]>> = {
    blocks: [],
    items: [],
    entities: [],
  };
  for (const [key, value] of Object.entries(lang)) {
    if (typeof value !== "string") continue;
    for (const [prefix, domain] of Object.entries(PREFIXES)) {
      if (!key.startsWith(prefix)) continue;
      const id = key.slice(prefix.length);
      // Subkeys such as block.minecraft.banner.base.black are tooltip text, not IDs.
      if (ID_PATTERN.test(id)) {
        entries[domain].push([id, domain === "items" ? resolveItemDisplayName(id, lang) : value]);
      }
      break;
    }
  }
  return {
    blocks: Object.fromEntries(entries.blocks),
    items: Object.fromEntries(entries.items),
    entities: Object.fromEntries(entries.entities),
  };
}

function filterDomain(names: Record<string, string>, ids: string[] | undefined): Record<string, string> {
  if (!ids) return {};
  const entries: Array<[string, string]> = [];
  for (const id of ids) {
    if (Object.hasOwn(names, id)) entries.push([id, names[id]!]);
  }
  return Object.fromEntries(entries);
}

function filterNames(names: LanguageNames, ids: ExtractNamesIds): LanguageNames {
  return {
    blocks: filterDomain(names.blocks, ids.blocks),
    items: filterDomain(names.items, ids.items),
    entities: filterDomain(names.entities, ids.entities),
  };
}

export async function extractNames(options: ExtractNamesOptions): Promise<ExtractNamesResult> {
  configureLogFromOptions(options);
  const codes = normalizeLanguageCodes(options.langs);
  const version = await resolveVersionId(options.version, options.cacheDir);
  const maps = await downloadLanguageMaps(version, codes, options.cacheDir);
  const languages: Record<string, LanguageNames> = {};
  for (const code of codes) {
    const names = parseLanguageNames(maps[code]!);
    languages[code] = options.ids ? filterNames(names, options.ids) : names;
  }
  return { version, languages };
}

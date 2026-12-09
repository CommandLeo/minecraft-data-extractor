import { decompile } from "@run-slicer/vf";

import { getExtractionCache } from "#core/cache";
import { formatCount, printCheck, printDebug, printDetail, printSection, printWarning } from "#core/log";
import { startProgress } from "#core/progress";
import type { Jar } from "#core/zip";

export function readLangMap(zip: Jar, language = "en_us"): Record<string, string> | null {
  const langEntry = zip.getEntry(`assets/minecraft/lang/${language}.json`);
  if (!langEntry) return null;
  return JSON.parse(langEntry.getData().toString("utf-8")) as Record<string, string>;
}

/** Classes per decompile call. Batching amortizes the per-call setup. */
const DECOMPILE_BATCH_SIZE = 80;

export async function decompileMinecraftClasses(
  zip: Jar,
  classInternalNames: string[],
  version: string,
  cacheDir?: string,
): Promise<Record<string, string>> {
  const cache = getExtractionCache(cacheDir);
  const decompiledDir = cache.decompiledDir(version);
  const result: Record<string, string> = {};
  const pending = new Set<string>();
  const uniqueNames = [...new Set(classInternalNames)];

  for (const name of uniqueNames) {
    const source = cache.getSource(version, name);
    if (source === undefined) {
      pending.add(name);
    } else {
      result[name] = source;
    }
  }
  const toDecompile = [...pending];

  printSection("Decompiler");
  printDetail(decompiledDir ?? "(memory)");
  if (toDecompile.length === 0) {
    printCheck(`${formatCount(uniqueNames.length)} classes (cached)`, 2);
    return result;
  }

  // Inner classes are passed as resources so the decompiler can resolve them.
  const allZipClasses = zip
    .getEntries()
    .filter(e => e.entryName.endsWith(".class"))
    .map(e => e.entryName.slice(0, -".class".length));
  const innerResources = new Map<string, string[]>();
  for (const target of toDecompile) {
    const prefix = `${target}$`;
    innerResources.set(
      target,
      allZipClasses.filter(c => c.startsWith(prefix)),
    );
  }

  const cached = uniqueNames.length - toDecompile.length;
  printDetail(`${formatCount(toDecompile.length)} to decompile${cached > 0 ? `, ${formatCount(cached)} cached` : ""}`);
  const t0 = Date.now();
  const progress = startProgress({ stage: "decompile", total: toDecompile.length, unit: "classes", indent: 4 });

  const started = new Set<string>();
  let processed = 0;
  const logger = {
    writeMessage: () => {},
    startProcessingClass: (name: string) => {
      if (started.has(name)) return;
      started.add(name);
      progress.update(++processed, name.split("/").pop());
    },
  };
  const readClass = async (name: string) => {
    const entry = zip.getEntry(`${name}.class`);
    return entry ? entry.getData() : null;
  };
  const store = (names: string[], decompiled: Record<string, string>) => {
    for (const name of names) {
      const source = decompiled[name];
      if (!source) continue;
      result[name] = source;
      cache.setSource(version, name, source);
      printDebug(name, 2);
    }
  };

  // Nested classes must be decompiled alone: in the same call as their parent,
  // Vineflower folds them into the parent's source and drops their own key.
  const batched = toDecompile.filter(name => !name.includes("$"));
  const nested = toDecompile.filter(name => name.includes("$"));
  try {
    for (let i = 0; i < batched.length; i += DECOMPILE_BATCH_SIZE) {
      const chunk = batched.slice(i, i + DECOMPILE_BATCH_SIZE);
      const resources = [...new Set(chunk.flatMap(name => innerResources.get(name) ?? []))];
      store(chunk, await decompile(chunk, { source: readClass, resources, logger }));
    }
    for (const name of nested) {
      store([name], await decompile([name], { source: readClass, resources: innerResources.get(name) ?? [], logger }));
    }
    const missing = toDecompile.filter(name => result[name] === undefined);
    if (missing.length > 0) {
      const shown = missing.slice(0, 5).join(", ");
      printWarning(
        `decompiler returned no source for ${formatCount(missing.length)} classes: ${shown}${missing.length > 5 ? ", ..." : ""}`,
      );
    }
    progress.done({ classes: toDecompile.length });
  } finally {
    progress.close();
  }

  const durationSec = ((Date.now() - t0) / 1000).toFixed(2);
  printCheck(`completed in ${durationSec}s`, 2);

  return result;
}

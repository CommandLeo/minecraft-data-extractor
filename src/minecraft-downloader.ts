import crypto from "node:crypto";
import fs from "node:fs";

import { getExtractionCache } from "#core/cache";
import { printDetail, printSection, printStep, printWarning } from "#core/log";
import { startProgress } from "#core/progress";
import type { VersionManifest, VersionPackage } from "#types/item";

import { openJarBuffer, openJarFile, type Jar } from "./core/zip.ts";

const MANIFEST_URL = "https://piston-meta.mojang.com/mc/game/version_manifest_v2.json";
const FETCH_TIMEOUT_MS = 60_000;
const MANIFEST_TTL_MS = 5 * 60_000;

function fetchWithTimeout(url: string): Promise<Response> {
  return fetch(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
}

async function fetchVersionManifest(cacheDir?: string): Promise<VersionManifest> {
  const cache = getExtractionCache(cacheDir);
  const memo = cache.getManifest(MANIFEST_TTL_MS);
  if (memo) return memo;

  try {
    const manifestRes = await fetchWithTimeout(MANIFEST_URL);
    if (manifestRes.ok) {
      const manifest = (await manifestRes.json()) as VersionManifest;
      cache.setManifest(manifest);
      return manifest;
    }
  } catch {}

  const cached = cache.getManifest() ?? cache.loadManifest();
  if (cached) {
    printWarning("failed to fetch live version manifest; using cached version manifest");
    return cached;
  }

  throw new Error(`Failed to fetch version manifest from ${MANIFEST_URL} and no cache is available.`);
}

export async function resolveVersionId(versionId?: string, cacheDir?: string): Promise<string> {
  if (!versionId || versionId.toLowerCase() === "latest" || versionId.toLowerCase() === "release") {
    const manifest = await fetchVersionManifest(cacheDir);
    return manifest.latest.release;
  }
  if (versionId.toLowerCase() === "snapshot") {
    const manifest = await fetchVersionManifest(cacheDir);
    return manifest.latest.snapshot;
  }
  return versionId;
}

export async function downloadMinecraftVersion(
  versionId?: string,
  cacheDir?: string,
): Promise<{ jarPath?: string; zip: Jar; resolvedVersion: string }> {
  printSection("Downloader");
  const resolvedVersion = await resolveVersionId(versionId, cacheDir);
  const cache = getExtractionCache(cacheDir);
  const jarPath = cache.jarPath(resolvedVersion);

  if (jarPath && fs.existsSync(jarPath)) {
    printStep("jar", `cached · ${formatSize(fs.statSync(jarPath).size)}`);
    printDetail(jarPath);
    return { jarPath, zip: await openJarFile(jarPath), resolvedVersion };
  }

  const memoryJar = cache.getJar(resolvedVersion);
  if (memoryJar) {
    printStep("jar", `cached · ${formatSize(memoryJar.length)}`);
    printDetail("(memory)");
    return { zip: openJarBuffer(memoryJar), resolvedVersion };
  }

  printDetail(`fetching manifest for ${resolvedVersion}...`);
  const manifest = await fetchVersionManifest(cacheDir);

  const versionEntry = manifest.versions.find(v => v.id.toLowerCase() === resolvedVersion.toLowerCase());
  if (!versionEntry) {
    throw new Error(
      `Version '${resolvedVersion}' not found in Mojang manifest. Available releases: ${manifest.latest.release}, snapshots: ${manifest.latest.snapshot}`,
    );
  }

  printDetail(`fetching metadata for ${versionEntry.id}...`);
  const pkgRes = await fetchWithTimeout(versionEntry.url);
  if (!pkgRes.ok) {
    throw new Error(
      `Failed to fetch package JSON for version ${resolvedVersion}: ${pkgRes.status} ${pkgRes.statusText}`,
    );
  }
  const pkg = (await pkgRes.json()) as VersionPackage;

  if (!pkg.downloads.client) {
    throw new Error(`No client download available for version ${resolvedVersion}`);
  }

  const { url: clientUrl, sha1: expectedSha1, size } = pkg.downloads.client;
  printDetail(`downloading client.jar · ${formatSize(size)}...`);

  const clientRes = await fetchWithTimeout(clientUrl);
  if (!clientRes.ok) {
    throw new Error(`Failed to download client.jar from ${clientUrl}: ${clientRes.status} ${clientRes.statusText}`);
  }

  const total = size || Number(clientRes.headers.get("content-length")) || 0;
  const progress = startProgress({ stage: "download", total, unit: "bytes", indent: 4 });
  let buffer = Buffer.alloc(0);
  try {
    if (clientRes.body) {
      const reader = clientRes.body.getReader();
      const chunks: Buffer[] = [];
      let received = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        const chunk = Buffer.from(value);
        chunks.push(chunk);
        received += chunk.length;
        progress.update(received);
      }
      buffer = Buffer.concat(chunks);
    } else {
      buffer = Buffer.from(await clientRes.arrayBuffer());
      progress.update(buffer.length);
    }
    progress.done({ bytes: buffer.length });
  } finally {
    progress.close();
  }

  if (expectedSha1) {
    const hash = crypto.createHash("sha1").update(buffer).digest("hex");
    if (hash.toLowerCase() !== expectedSha1.toLowerCase()) {
      // Never cache a corrupt download: later runs would reuse it instead of retrying.
      throw new Error(`SHA1 mismatch for client.jar: expected ${expectedSha1}, got ${hash}`);
    }
  }

  cache.setJar(resolvedVersion, buffer);
  // setJar is best-effort: a read-only cache dir leaves the jar in memory only.
  const onDisk = jarPath !== undefined && fs.existsSync(jarPath);
  printStep("jar", `downloaded · ${formatSize(buffer.length)}`);
  printDetail(onDisk ? jarPath : "(memory)");

  return {
    jarPath: onDisk ? jarPath : undefined,
    zip: onDisk ? await openJarFile(jarPath) : openJarBuffer(buffer),
    resolvedVersion,
  };
}

export function normalizeLanguageCodes(languages: string[]): string[] {
  const codes = new Set<string>();
  for (const language of languages) {
    const lang = language.toLowerCase();
    if (!/^[a-z0-9_]+$/.test(lang)) {
      throw new Error(`Invalid language code '${language}'. Expected a code such as en_us.`);
    }
    codes.add(lang);
  }
  return [...codes];
}

export async function downloadLanguageMaps(
  versionId: string,
  languages: string[],
  cacheDir?: string,
): Promise<Record<string, Record<string, string>>> {
  const codes = normalizeLanguageCodes(languages);
  const cache = getExtractionCache(cacheDir);
  const maps: Record<string, Record<string, string>> = {};
  const missing: string[] = [];
  for (const lang of codes) {
    const cached = cache.getLang(versionId, lang);
    if (cached) maps[lang] = cached;
    else missing.push(lang);
  }
  if (missing.length === 0) return maps;

  const manifest = await fetchVersionManifest(cacheDir);
  const versionEntry = manifest.versions.find(v => v.id.toLowerCase() === versionId.toLowerCase());
  if (!versionEntry) {
    throw new Error(`Version '${versionId}' not found in Mojang manifest`);
  }

  const packageRes = await fetchWithTimeout(versionEntry.url);
  if (!packageRes.ok) {
    throw new Error(`Failed to fetch package JSON for version ${versionId}: ${packageRes.status}`);
  }
  const pkg = (await packageRes.json()) as VersionPackage;
  if (!pkg.assetIndex) {
    throw new Error(`Version ${versionId} has no asset index`);
  }

  const indexRes = await fetchWithTimeout(pkg.assetIndex.url);
  if (!indexRes.ok) {
    throw new Error(`Failed to fetch asset index for version ${versionId}: ${indexRes.status}`);
  }
  const index = (await indexRes.json()) as { objects?: Record<string, { hash: string; size: number }> };
  const objects = index.objects ?? {};

  await Promise.all(
    missing.map(async lang => {
      const key = `minecraft/lang/${lang}.json`;
      const asset = objects[key];
      if (!asset) {
        const available = Object.keys(objects)
          .filter(name => name.startsWith("minecraft/lang/") && name.endsWith(".json"))
          .map(name => name.slice("minecraft/lang/".length, -".json".length))
          .toSorted();
        throw new Error(
          `Language '${lang}' is not available for ${versionId}. Available languages: ${available.join(", ")}`,
        );
      }

      const assetUrl = `https://resources.download.minecraft.net/${asset.hash.slice(0, 2)}/${asset.hash}`;
      const assetRes = await fetchWithTimeout(assetUrl);
      if (!assetRes.ok) {
        throw new Error(`Failed to download language '${lang}' for ${versionId}: ${assetRes.status}`);
      }
      const langMap = JSON.parse(await assetRes.text()) as Record<string, string>;
      cache.setLang(versionId, lang, langMap);
      maps[lang] = langMap;
    }),
  );
  return maps;
}

export async function downloadLanguageMap(
  versionId: string,
  language: string,
  cacheDir?: string,
): Promise<Record<string, string>> {
  const maps = await downloadLanguageMaps(versionId, [language], cacheDir);
  return maps[language.toLowerCase()]!;
}

function formatSize(bytes: number): string {
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

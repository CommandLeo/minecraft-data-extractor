import fs from "node:fs";
import path from "node:path";

import type { VersionManifest } from "#types/item";

const MAX_CACHED_SOURCES = 2048;
const MAX_CACHED_JARS = 2;

/**
 * In-memory extraction cache with an optional disk mirror. One instance lives per cache
 * directory (or one for memory-only), so repeated runs share downloads and decompiled sources.
 */
export class ExtractionCache {
  readonly dir?: string;
  #manifest?: VersionManifest;
  #manifestAt = 0;
  #jars = new Map<string, Buffer>();
  #sources = new Map<string, string>();
  #langs = new Map<string, Record<string, string>>();

  constructor(cacheDir?: string) {
    this.dir = cacheDir ? path.resolve(cacheDir) : undefined;
  }

  getManifest(maxAgeMs = Number.POSITIVE_INFINITY): VersionManifest | undefined {
    if (!this.#manifest) return undefined;
    if (maxAgeMs !== Number.POSITIVE_INFINITY && Date.now() - this.#manifestAt > maxAgeMs) return undefined;
    return this.#manifest;
  }

  loadManifest(): VersionManifest | undefined {
    if (this.#manifest) return this.#manifest;
    const file = this.#file("version_manifest_v2.json");
    if (!file || !fs.existsSync(file)) return undefined;
    this.#manifest = JSON.parse(fs.readFileSync(file, "utf-8")) as VersionManifest;
    this.#manifestAt = 0;
    return this.#manifest;
  }

  setManifest(manifest: VersionManifest): void {
    this.#manifest = manifest;
    this.#manifestAt = Date.now();
    const file = this.#file("version_manifest_v2.json");
    if (file) this.#write(file, JSON.stringify(manifest));
  }

  jarPath(version: string): string | undefined {
    return this.#file("jars", version, "client.jar");
  }

  getJar(version: string): Buffer | undefined {
    const cached = this.#jars.get(version);
    if (cached) return cached;
    const file = this.jarPath(version);
    if (!file || !fs.existsSync(file)) return undefined;
    const buffer = fs.readFileSync(file);
    this.#rememberJar(version, buffer);
    return buffer;
  }

  setJar(version: string, buffer: Buffer): void {
    const file = this.jarPath(version);
    if (!file) {
      this.#rememberJar(version, buffer);
      return;
    }
    this.#write(file, buffer);
    // Do not keep a second 37 MB copy once the jar is safely on disk.
    if (!fs.existsSync(file)) this.#rememberJar(version, buffer);
  }

  /** A long-lived process extracts many versions; keep only the newest JARs. */
  #rememberJar(version: string, buffer: Buffer): void {
    this.#jars.set(version, buffer);
    if (this.#jars.size <= MAX_CACHED_JARS) return;
    const oldest = this.#jars.keys().next().value;
    if (oldest !== undefined) this.#jars.delete(oldest);
  }

  decompiledDir(version: string): string | undefined {
    return this.#file("decompiled", version);
  }

  getSource(version: string, name: string): string | undefined {
    const key = `${version}/${name}`;
    const cached = this.#sources.get(key);
    if (cached) return cached;
    const file = this.#file("decompiled", version, `${name}.java`);
    if (!file || !fs.existsSync(file)) return undefined;
    const source = fs.readFileSync(file, "utf-8");
    this.#rememberSource(key, source);
    return source;
  }

  setSource(version: string, name: string, source: string): void {
    const key = `${version}/${name}`;
    this.#rememberSource(key, source);
    const file = this.#file("decompiled", version, `${name}.java`);
    if (file) this.#write(file, source);
  }

  /** A long-lived process extracts many versions; keep the read cache bounded. */
  #rememberSource(key: string, source: string): void {
    this.#sources.set(key, source);
    if (this.#sources.size <= MAX_CACHED_SOURCES) return;
    const oldest = this.#sources.keys().next().value;
    if (oldest !== undefined) this.#sources.delete(oldest);
  }

  getLang(version: string, language: string): Record<string, string> | undefined {
    const key = `${version}/${language}`;
    const cached = this.#langs.get(key);
    if (cached) return cached;
    const file = this.#file("lang", version, `${language}.json`);
    if (!file || !fs.existsSync(file)) return undefined;
    const lang = JSON.parse(fs.readFileSync(file, "utf-8")) as Record<string, string>;
    this.#langs.set(key, lang);
    return lang;
  }

  setLang(version: string, language: string, lang: Record<string, string>): void {
    this.#langs.set(`${version}/${language}`, lang);
    const file = this.#file("lang", version, `${language}.json`);
    if (file) this.#write(file, JSON.stringify(lang));
  }

  /** Best-effort cache write: a read-only or full cache directory must not fail the extraction. */
  #write(file: string, data: string | Buffer): void {
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      // Unique temp name so concurrent extractions cannot interleave on one file.
      const temporary = `${file}.${process.pid}-${Math.random().toString(36).slice(2)}.tmp`;
      fs.writeFileSync(temporary, data);
      fs.renameSync(temporary, file);
    } catch {}
  }

  #file(...parts: string[]): string | undefined {
    return this.dir ? path.join(this.dir, ...parts) : undefined;
  }
}

const caches = new Map<string, ExtractionCache>();
const MAX_CACHES = 8;

export function getExtractionCache(cacheDir?: string): ExtractionCache {
  const key = cacheDir ? path.resolve(cacheDir) : "";
  let cache = caches.get(key);
  if (!cache) {
    cache = new ExtractionCache(cacheDir);
    caches.set(key, cache);
    if (caches.size > MAX_CACHES) {
      const oldest = caches.keys().next().value;
      if (oldest !== undefined && oldest !== key) caches.delete(oldest);
    }
  }
  return cache;
}

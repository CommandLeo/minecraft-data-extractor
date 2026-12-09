import { describe, expect, test } from "bun:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { ExtractionCache } from "#core/cache";

describe("extraction cache", () => {
  test("keeps artifacts in memory without a cache directory", () => {
    const cache = new ExtractionCache();
    const buffer = Buffer.from("jar");

    cache.setJar("1.0", buffer);
    cache.setSource("1.0", "a/A", "class A {}");
    cache.setLang("1.0", "en_us", { key: "value" });

    expect(cache.jarPath("1.0")).toBeUndefined();
    expect(cache.getJar("1.0")).toBe(buffer);
    expect(cache.getSource("1.0", "a/A")).toBe("class A {}");
    expect(cache.getLang("1.0", "en_us")).toEqual({ key: "value" });
  });

  test("keeps only the newest in-memory jars", () => {
    const cache = new ExtractionCache();
    cache.setJar("1.0", Buffer.from("one"));
    cache.setJar("2.0", Buffer.from("two"));
    cache.setJar("3.0", Buffer.from("three"));

    expect(cache.getJar("1.0")).toBeUndefined();
    expect(cache.getJar("2.0")?.toString()).toBe("two");
    expect(cache.getJar("3.0")?.toString()).toBe("three");
  });

  test("mirrors artifacts to disk when a cache directory is set", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mc-cache-"));
    try {
      const cache = new ExtractionCache(dir);
      cache.setJar("1.0", Buffer.from("jar"));
      cache.setSource("1.0", "a/A", "class A {}");
      cache.setLang("1.0", "en_us", { key: "value" });

      const reloaded = new ExtractionCache(dir);
      expect(reloaded.getJar("1.0")?.toString()).toBe("jar");
      expect(reloaded.getSource("1.0", "a/A")).toBe("class A {}");
      expect(reloaded.getLang("1.0", "en_us")).toEqual({ key: "value" });
      expect(fs.existsSync(reloaded.jarPath("1.0")!)).toBe(true);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  test("keeps working when the cache directory cannot be written", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mc-cache-"));
    const file = path.join(dir, "not-a-directory");
    fs.writeFileSync(file, "x");
    try {
      const cache = new ExtractionCache(file);
      expect(() => cache.setJar("1.0", Buffer.from("jar"))).not.toThrow();
      expect(cache.getJar("1.0")?.toString()).toBe("jar");
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

import { afterEach, describe, expect, test } from "bun:test";

import AdmZip from "adm-zip";

import { getExtractionCache } from "#core/cache";
import { configureLog } from "#core/log";
import { downloadMinecraftVersion, resolveVersionId } from "#minecraft/downloader";

afterEach(() => configureLog({ mode: "text" }));

describe("minecraft downloader", () => {
  test("resolves latest and snapshot aliases", async () => {
    getExtractionCache().setManifest({
      latest: { release: "1.2.3", snapshot: "1.2.4-snapshot-1" },
      versions: [],
    });

    expect(await resolveVersionId("latest")).toBe("1.2.3");
    expect(await resolveVersionId("snapshot")).toBe("1.2.4-snapshot-1");
  });

  test("reuses a jar held in memory", async () => {
    configureLog({ mode: "off" });
    const version = "test-memory-jar";
    const zip = new AdmZip();
    zip.addFile("test.txt", Buffer.from("test"));
    getExtractionCache().setJar(version, zip.toBuffer());

    const result = await downloadMinecraftVersion(version);
    expect(result.zip.getEntry("test.txt")?.getData().toString()).toBe("test");
    result.zip.close?.();
  });
});

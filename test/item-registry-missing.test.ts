import { describe, expect, test } from "bun:test";

import AdmZip from "adm-zip";

import { getExtractionCache } from "#core/cache";
import { extractItems } from "#features/items/run";

describe("missing item registry", () => {
  test("skips modules that need item.registry instead of throwing", async () => {
    const version = "test-missing-item-registry";
    const zip = new AdmZip();
    zip.addFile("version.json", Buffer.from(JSON.stringify({ world_version: 5000 })));
    zip.addFile("assets/minecraft/lang/en_us.json", Buffer.from(JSON.stringify({ "language.code": "en_us" })));
    getExtractionCache().setJar(version, zip.toBuffer());

    const result = await extractItems({ version, log: "off" });

    expect(result.data).toEqual([]);
    expect(result.skipped["item.registry"]).toBeDefined();
    expect(result.skipped["item.mob-visibility"]).toContain("requires item.registry");
  });
});

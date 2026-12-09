import { describe, expect, test } from "bun:test";

import AdmZip from "adm-zip";

import type { ModuleContext } from "#core/pipeline/module";
import { entityTagModule } from "#features/shared/entity-tags";
import type { EntityTagData } from "#features/shared/entity-tags";

function readTags(directory: string): EntityTagData {
  const zip = new AdmZip();
  zip.addFile(`${directory}undead.json`, Buffer.from(JSON.stringify({ values: ["minecraft:zombie"] })));
  const ctx = { zip } as unknown as ModuleContext;
  return entityTagModule.create(ctx).data as EntityTagData;
}

describe("entity tags", () => {
  test("reads the modern entity_type directory", () => {
    expect(readTags("data/minecraft/tags/entity_type/").undead.has("minecraft:zombie")).toBe(true);
  });

  test("reads the pre-1.21 entity_types directory", () => {
    expect(readTags("data/minecraft/tags/entity_types/").undead.has("minecraft:zombie")).toBe(true);
  });
});

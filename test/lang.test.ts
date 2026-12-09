import { describe, expect, test } from "bun:test";

import AdmZip from "adm-zip";

import { readLangMap } from "#minecraft/decompiler";

function langZip(): AdmZip {
  const zip = new AdmZip();
  zip.addFile("assets/minecraft/lang/en_us.json", Buffer.from(JSON.stringify({ "item.minecraft.apple": "Apple" })));
  zip.addFile("assets/minecraft/lang/it_it.json", Buffer.from(JSON.stringify({ "item.minecraft.apple": "Mela" })));
  return zip;
}

describe("language maps", () => {
  test("reads the bundled language", () => {
    expect(readLangMap(langZip())).toEqual({ "item.minecraft.apple": "Apple" });
  });

  test("reads a requested bundled language", () => {
    expect(readLangMap(langZip(), "it_it")).toEqual({ "item.minecraft.apple": "Mela" });
  });

  test("returns null when the language is not bundled", () => {
    expect(readLangMap(langZip(), "fr_fr")).toBeNull();
  });
});

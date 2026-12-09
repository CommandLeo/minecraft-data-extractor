import { describe, expect, test } from "bun:test";

import AdmZip from "adm-zip";

import { extractGameDataVersion } from "#core/jar";

function jarWith(versionJson: string | null): AdmZip {
  const zip = new AdmZip();
  if (versionJson !== null) zip.addFile("version.json", Buffer.from(versionJson));
  return zip;
}

describe("game data version", () => {
  test("reads a positive world_version", () => {
    expect(extractGameDataVersion(jarWith('{"world_version":5000}'))).toBe(5000);
  });

  test("fails instead of returning 0 for a missing version.json", () => {
    expect(() => extractGameDataVersion(jarWith(null))).toThrow("no version.json");
  });

  test("fails instead of returning 0 for a missing world_version", () => {
    expect(() => extractGameDataVersion(jarWith('{"id":"test"}'))).toThrow("no positive world_version");
  });
});

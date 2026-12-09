import type { Jar } from "#core/zip";

export function extractGameDataVersion(zip: Jar): number {
  const versionEntry = zip.getEntry("version.json");
  if (!versionEntry) throw new Error("client.jar has no version.json; cannot read world_version");

  let data: { world_version?: unknown };
  try {
    data = JSON.parse(versionEntry.getData().toString("utf-8"));
  } catch (error) {
    throw new Error(`failed to parse version.json from client.jar: ${String(error)}`, { cause: error });
  }
  if (typeof data.world_version === "number" && data.world_version > 0) return data.world_version;
  throw new Error("client.jar version.json has no positive world_version");
}

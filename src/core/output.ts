import fs from "node:fs";
import path from "node:path";

export function writeOutput(outputPath: string, data: unknown, version?: string): string {
  const target = version ? outputPath.replaceAll("{version}", version) : outputPath;
  const normalized = path.normalize(target);
  const resolved =
    path.isAbsolute(target) || normalized === "out" || normalized.startsWith(`out${path.sep}`)
      ? path.resolve(target)
      : path.resolve("out", target);
  fs.mkdirSync(path.dirname(resolved), { recursive: true });
  const json = JSON.stringify(data);
  const temporary = `${resolved}.${process.pid}-${Math.random().toString(36).slice(2)}.tmp`;
  try {
    fs.writeFileSync(temporary, json, "utf-8");
    fs.renameSync(temporary, resolved);
  } catch (error) {
    fs.rmSync(temporary, { force: true });
    throw error;
  }
  return resolved;
}

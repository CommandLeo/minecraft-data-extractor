import { describe, expect, test } from "bun:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { writeOutput } from "#core/output";

describe("output", () => {
  test("resolves every version placeholder in the file name", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mc-output-"));
    try {
      const file = writeOutput(path.join(dir, "{version}", "data-{version}.json"), { ok: true }, "26.3");
      expect(file).toBe(path.join(dir, "26.3", "data-26.3.json"));
      expect(JSON.parse(fs.readFileSync(file, "utf-8"))).toEqual({ ok: true });
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  test("leaves paths without a placeholder alone", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mc-output-"));
    try {
      const file = writeOutput(path.join(dir, "data.json"), { ok: true }, "26.3");
      expect(file).toBe(path.join(dir, "data.json"));
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  test("keeps the previous file when serialization fails", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mc-output-"));
    const file = path.join(dir, "data.json");
    fs.writeFileSync(file, "previous", "utf-8");
    try {
      expect(() => writeOutput(file, { bad: 1n })).toThrow();
      expect(fs.readFileSync(file, "utf-8")).toBe("previous");
      expect(fs.readdirSync(dir).filter(name => name.endsWith(".tmp"))).toEqual([]);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

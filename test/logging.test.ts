import { afterEach, describe, expect, test } from "bun:test";

import { configureLog } from "#core/log";
import { extractBlocks } from "#features/blocks/run";

function capture(run: () => Promise<unknown>): Promise<string[]> {
  const lines: string[] = [];
  const original = console.log;
  const originalError = console.error;
  console.log = (...args: unknown[]) => lines.push(args.join(" "));
  console.error = (...args: unknown[]) => lines.push(args.join(" "));
  return run()
    .then(() => lines)
    .finally(() => {
      console.log = original;
      console.error = originalError;
    });
}

afterEach(() => configureLog({ mode: "text" }));

describe("library logging", () => {
  test("is off by default", async () => {
    const lines = await capture(() => extractBlocks({ listFeatures: true }));
    expect(lines).toEqual([]);
  });

  test("can be enabled explicitly", async () => {
    const lines = await capture(() => extractBlocks({ listFeatures: true, log: "text" }));
    expect(lines.join("\n")).toContain("block.registry");
  });
});

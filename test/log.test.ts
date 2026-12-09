import { afterEach, describe, expect, test } from "bun:test";
import { stripVTControlCharacters } from "node:util";

import { configureLog, formatCount, printFeatureGroups, printRows, printWarning } from "#core/log";

afterEach(() => configureLog({ mode: "text" }));

function capture(run: () => void, mode: "text" | "json" | "off" = "text", level: "debug" | "info" = "info"): string[] {
  configureLog({ mode, level });
  const lines: string[] = [];
  const original = console.log;
  const originalError = console.error;
  console.log = (...args: unknown[]) => lines.push(stripVTControlCharacters(args.join(" ")));
  console.error = (...args: unknown[]) => lines.push(stripVTControlCharacters(args.join(" ")));
  try {
    run();
  } finally {
    console.log = original;
    console.error = originalError;
  }
  return lines;
}

describe("console formatting", () => {
  test("formats counts with thousands separators", () => {
    expect(formatCount(1286)).toBe("1,286");
    expect(formatCount(1658)).toBe("1,658");
  });

  test("aligns label rows", () => {
    const lines = capture(() =>
      printRows(
        [
          ["cache", ".cache"],
          ["features", "17 enabled"],
        ],
        2,
      ),
    );
    expect(lines).toEqual(["  cache     .cache", "  features  17 enabled"]);
  });

  test("emits structured JSON events", () => {
    const lines = capture(() => printRows([["blocks", "1,311"]]), "json");
    const event = JSON.parse(lines[0]!);
    expect(event.level).toBe("info");
    expect(event.event).toBe("log.rows");
    expect(event.rows).toEqual([["blocks", "1,311"]]);
    expect(typeof event.ts).toBe("string");
  });

  test("emits one feature event with groups", () => {
    const lines = capture(
      () =>
        printFeatureGroups([
          { id: "block.registry", group: "block" },
          { id: "block.collision-shapes", group: "block" },
          { id: "shared.tags", group: "shared" },
        ]),
      "json",
    );
    const event = JSON.parse(lines[0]!);
    expect(event.event).toBe("features");
    expect(event.groups).toEqual([
      { group: "block", ids: ["block.registry", "block.collision-shapes"] },
      { group: "shared", ids: ["shared.tags"] },
    ]);
  });

  test("stays silent when off", () => {
    expect(capture(() => printWarning("nope"), "off")).toEqual([]);
  });
});

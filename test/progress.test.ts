import { afterEach, describe, expect, test } from "bun:test";

import { configureLog, printWarning } from "#core/log";
import { startProgress } from "#core/progress";

afterEach(() => configureLog({ mode: "text" }));

function captureConsole(run: () => void): string[] {
  const lines: string[] = [];
  const original = console.log;
  const originalError = console.error;
  console.log = (...args: unknown[]) => lines.push(args.join(" "));
  console.error = (...args: unknown[]) => lines.push(args.join(" "));
  try {
    run();
  } finally {
    console.log = original;
    console.error = originalError;
  }
  return lines;
}

function captureStderr(run: (writes: string[]) => void, options: { tty?: boolean; columns?: number } = {}): string[] {
  const writes: string[] = [];
  const originalWrite = process.stderr.write;
  const originalIsTTY = process.stderr.isTTY;
  const originalColumns = process.stderr.columns;
  Object.defineProperty(process.stderr, "isTTY", { value: options.tty ?? false, configurable: true });
  Object.defineProperty(process.stderr, "columns", { value: options.columns, configurable: true });
  process.stderr.write = ((chunk: string | Uint8Array) => {
    writes.push(String(chunk));
    return true;
  }) as typeof process.stderr.write;
  try {
    run(writes);
  } finally {
    process.stderr.write = originalWrite;
    Object.defineProperty(process.stderr, "isTTY", { value: originalIsTTY, configurable: true });
    Object.defineProperty(process.stderr, "columns", { value: originalColumns, configurable: true });
  }
  return writes;
}

async function captureStderrAsync(
  run: (writes: string[]) => Promise<void>,
  options: { tty?: boolean; columns?: number } = {},
): Promise<string[]> {
  const writes: string[] = [];
  const originalWrite = process.stderr.write;
  const originalIsTTY = process.stderr.isTTY;
  const originalColumns = process.stderr.columns;
  Object.defineProperty(process.stderr, "isTTY", { value: options.tty ?? false, configurable: true });
  Object.defineProperty(process.stderr, "columns", { value: options.columns, configurable: true });
  process.stderr.write = ((chunk: string | Uint8Array) => {
    writes.push(String(chunk));
    return true;
  }) as typeof process.stderr.write;
  try {
    await run(writes);
  } finally {
    process.stderr.write = originalWrite;
    Object.defineProperty(process.stderr, "isTTY", { value: originalIsTTY, configurable: true });
    Object.defineProperty(process.stderr, "columns", { value: originalColumns, configurable: true });
  }
  return writes;
}

describe("progress", () => {
  test("emits start, progress and done events in JSON mode", () => {
    configureLog({ mode: "json" });
    const lines = captureConsole(() => {
      const progress = startProgress({ stage: "extract", total: 4, unit: "blocks" });
      progress.update(2, "OAK_STAIRS");
      progress.update(4, "OAK_PLANKS");
      progress.done({ count: 4 });
    });
    const events = lines.map(line => JSON.parse(line));
    expect(events.map(event => event.event)).toEqual(["stage.start", "stage.progress", "stage.progress", "stage.done"]);
    expect(events[0]).toMatchObject({ stage: "extract", total: 4, unit: "blocks" });
    expect(events[1]).toMatchObject({ item: "OAK_STAIRS" });
    expect(events[3]).toMatchObject({ stage: "extract", count: 4 });
  });

  test("emits nothing in off mode", () => {
    configureLog({ mode: "off" });
    const lines = captureConsole(() => {
      const progress = startProgress({ stage: "extract", total: 4, unit: "blocks" });
      progress.update(4);
      progress.done();
    });
    expect(lines).toEqual([]);
  });

  test("draws the bar on a TTY", () => {
    configureLog({ mode: "text" });
    const writes = captureStderr(
      () => {
        const progress = startProgress({ stage: "extract", total: 4, unit: "blocks" });
        progress.update(2, "OAK_STAIRS");
        progress.update(4, "OAK_PLANKS");
        progress.done();
      },
      { tty: true, columns: 100 },
    );
    const raw = writes.join("");
    // Colours are only emitted on a TTY; strip them before checking the text.
    const ansi = new RegExp(`${String.fromCharCode(27)}\\[[0-9;?]*[a-zA-Z]`, "g");
    const output = raw.replace(ansi, "");
    expect(output).toContain("█");
    expect(output).toContain("░");
    expect(output).toContain("extract █");
    expect(output).toContain("100%");
    expect(output).toContain("OAK_STAIRS");
    expect(output).toContain("OAK_PLANKS");
    expect(output).toContain("extract: 4/4 blocks ·");
    expect(output).toContain("  extract ");
    // Cursor save/restore is skipped because logs move the bar.
    expect(raw).not.toContain("\x1b7");
    expect(raw).not.toContain("\x1b8");
    // Autowrap is turned off so a narrow terminal gets one bar line, not many.
    expect(raw).toContain("\x1b[?7l");
    expect(raw).toContain("\x1b[?7h");
  });

  test("keeps the bar line within a narrow terminal", () => {
    configureLog({ mode: "text" });
    const writes = captureStderr(
      () => {
        const progress = startProgress({ stage: "extract", total: 100, unit: "blocks" });
        progress.update(50, "a".repeat(100));
        progress.done();
      },
      { tty: true, columns: 40 },
    );
    const ansi = new RegExp(`${String.fromCharCode(27)}\\[[0-9;?]*[a-zA-Z]`, "g");
    const barFrames = writes
      .join("")
      .split("\x1b[1G")
      .map(frame => frame.replace(ansi, ""))
      .filter(frame => frame.includes("%") && !frame.includes("extract:"));
    expect(barFrames.length).toBeGreaterThan(0);
    expect(barFrames.every(frame => frame.length <= 40)).toBe(true);
  });

  test("prints only the recap when stderr is not a TTY", () => {
    configureLog({ mode: "text" });
    const writes = captureStderr(() => {
      const progress = startProgress({ stage: "extract", total: 4, unit: "blocks" });
      progress.update(1, "OAK_STAIRS");
      progress.update(4, "OAK_PLANKS");
      progress.done();
    });
    const output = writes.join("");
    expect(output).not.toContain("█");
    expect(output).not.toContain("%");
    expect(writes).toHaveLength(1);
    expect(output).toContain("extract: 4/4 blocks ·");
  });

  test("close stops a failed stage without reporting completion", () => {
    configureLog({ mode: "json" });
    const lines = captureConsole(() => {
      const progress = startProgress({ stage: "extract", total: 4, unit: "blocks" });
      progress.update(2, "OAK_STAIRS");
      progress.close();
      progress.update(4, "OAK_PLANKS");
      progress.done();
    });
    const events = lines.map(line => JSON.parse(line));
    expect(events.map(event => event.event)).toEqual(["stage.start", "stage.progress"]);
  });

  test("redraws the bar after a log clears its line", () => {
    configureLog({ mode: "text" });
    captureStderr(
      writes => {
        const progress = startProgress({ stage: "extract", total: 4, unit: "blocks" });
        progress.update(2, "OAK_STAIRS");
        const mark = writes.length;
        const originalError = console.error;
        console.error = () => {};
        try {
          printWarning("warning after the frame");
        } finally {
          console.error = originalError;
        }
        expect(writes.slice(mark).join("")).toContain("OAK_STAIRS");
        progress.done();
      },
      { tty: true, columns: 100 },
    );
  });

  test("repaints with the new width after the terminal is resized", async () => {
    configureLog({ mode: "text" });
    await captureStderrAsync(
      async writes => {
        const progress = startProgress({ stage: "extract", total: 4, unit: "blocks" });
        try {
          progress.update(1, "OAK_STAIRS");
          const mark = writes.length;
          Object.defineProperty(process.stderr, "columns", { value: 40, configurable: true });
          await Bun.sleep(150);
          const frame = writes.slice(mark).join("");
          expect(frame).toContain("█".repeat(3));
          expect(frame).not.toContain("█".repeat(6));
        } finally {
          progress.close();
        }
      },
      { tty: true, columns: 100 },
    );
  });

  test("keeps a tiny terminal to one bar row", () => {
    configureLog({ mode: "text" });
    const writes = captureStderr(
      () => {
        const progress = startProgress({ stage: "extract", total: 100, unit: "blocks" });
        progress.update(50, "a".repeat(100));
        progress.close();
      },
      { tty: true, columns: 5 },
    );
    const raw = writes.join("");
    expect(raw).toContain("\x1b[?7l");
    expect(raw).not.toContain("\n");
  });

  test("installs no signal handlers, so Ctrl-C stays native", () => {
    configureLog({ mode: "text" });
    const sigint = process.listenerCount("SIGINT");
    const sigterm = process.listenerCount("SIGTERM");
    captureStderr(
      () => {
        const progress = startProgress({ stage: "extract", total: 100, unit: "blocks" });
        progress.update(50, "OAK_STAIRS");
        expect(process.listenerCount("SIGINT")).toBe(sigint);
        expect(process.listenerCount("SIGTERM")).toBe(sigterm);
        progress.done();
      },
      { tty: true, columns: 60 },
    );
  });
});

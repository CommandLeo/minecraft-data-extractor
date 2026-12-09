import { styleText } from "node:util";

export type LogMode = "off" | "text" | "json";
export type LogLevel = "debug" | "info" | "warn" | "error";

const LEVELS: Record<LogLevel, number> = { debug: 0, info: 1, warn: 2, error: 3 };

let mode: LogMode = "text";
let minimumLevel: LogLevel = "info";
const META_LABEL_WIDTH = 10;

export function configureLog(
  options: { mode?: LogMode; silent?: boolean; json?: boolean; level?: LogLevel } = {},
): void {
  mode = options.mode ?? (options.silent ? "off" : options.json ? "json" : options.silent === false ? "text" : mode);
  minimumLevel = options.level ?? "info";
}

/** Applies the standard `ExtractOptions` logging fields. */
export function configureLogFromOptions(options: {
  log?: LogMode;
  logLevel?: LogLevel;
  silent?: boolean;
  json?: boolean;
}): void {
  configureLog({
    mode:
      options.log ??
      (options.silent === true ? "off" : options.json ? "json" : options.silent === false ? "text" : "off"),
    level: options.logLevel,
  });
}

export function getLogMode(): LogMode {
  return mode;
}

export function formatCount(value: number): string {
  return value.toLocaleString("en-US");
}

function write(text: string, error: boolean): void {
  if (error) console.error(text);
  else console.log(text);
}

let redrawProgress: (() => void) | undefined;

/** Lets the active progress bar repaint its line after a log moved the cursor. */
export function setProgressRedraw(redraw: (() => void) | undefined): void {
  redrawProgress = redraw;
}

export function emitLog(
  level: LogLevel,
  event: string,
  data: Record<string, unknown> = {},
  text?: () => string | string[],
): void {
  if (mode === "off" || LEVELS[level] < LEVELS[minimumLevel]) return;
  const isError = level === "warn" || level === "error";
  // Progress draws with \r on stderr; clear it before any log line so the two never share a line.
  if (mode === "text" && process.stderr.isTTY) process.stderr.write("\r\x1b[K");
  if (mode === "json") {
    write(JSON.stringify({ ts: new Date().toISOString(), level, event, ...data }), isError);
    return;
  }
  const rendered = text?.();
  if (rendered === undefined) return;
  for (const line of Array.isArray(rendered) ? rendered : [rendered]) write(line, isError);
  redrawProgress?.();
}

export function printHeader(title: string, version: string): void {
  emitLog(
    "info",
    "run.start",
    { title, version },
    () => `${styleText(["bold", "cyan"], title)} ${styleText("dim", `· ${version}`)}`,
  );
}

export function printMeta(rows: Array<[string, string]>): void {
  printRows(rows, 2, META_LABEL_WIDTH);
}

export function printSection(title: string): void {
  emitLog("info", "log.section", { title }, () => `\n${styleText("bold", title)}`);
}

export function printSubsection(title: string): void {
  emitLog("info", "log.subsection", { title }, () => `  ${styleText("cyan", title)}`);
}

export function printRows(rows: Array<[string, string]>, indent = 4, labelWidth?: number): void {
  if (rows.length === 0) return;
  const width = labelWidth ?? Math.max(...rows.map(([label]) => label.length));
  emitLog("info", "log.rows", { rows }, () =>
    rows.map(([label, value]) => `${" ".repeat(indent)}${styleText("dim", label.padEnd(width))}  ${value}`),
  );
}

export function printStep(label: string, message: string): void {
  emitLog(
    "info",
    "log.step",
    { label, message },
    () => `  ${styleText("green", "✓")} ${styleText("dim", label.padEnd(10))}  ${message}`,
  );
}

export function printDetail(message: string, indent = 4): void {
  emitLog("info", "log.detail", { message }, () => `${" ".repeat(indent)}${message}`);
}

export function printDebug(message: string, indent = 4): void {
  emitLog("debug", "log.debug", { message }, () => `${" ".repeat(indent)}${message}`);
}

export function printCheck(message: string, indent = 4): void {
  emitLog("info", "log.check", { message }, () => `${" ".repeat(indent)}${styleText("green", "✓")} ${message}`);
}

export function printWarning(message: string): void {
  emitLog("warn", "log.warning", { message }, () => `${styleText("yellow", "!")} ${message}`);
}

/** A warning sink that prints each key once for the lifetime of the caller. */
export function createWarnOnce(): (key: string, message: string) => void {
  const warned = new Set<string>();
  return (key, message) => {
    if (warned.has(key)) return;
    warned.add(key);
    printWarning(message);
  };
}

function printError(message: string): void {
  emitLog("error", "log.error", { message }, () => `${styleText("red", "✗")} ${message}`);
}

export function printFeatureGroups(modules: Array<{ id: string; group: string }>, indent = 2): void {
  const grouped = new Map<string, string[]>();
  for (const module of modules) {
    const list = grouped.get(module.group) ?? [];
    list.push(module.id);
    grouped.set(module.group, list);
  }

  if (grouped.size === 0 || mode === "off" || LEVELS.info < LEVELS[minimumLevel]) return;
  if (mode === "json") {
    emitLog("info", "features", {
      groups: [...grouped].map(([group, ids]) => ({ group, ids })),
    });
    return;
  }

  const width = Math.max(META_LABEL_WIDTH, ...[...grouped.keys()].map(group => group.length));
  const columns = process.stdout.columns ?? 100;
  const available = Math.max(40, columns - indent - width - 2);
  const lines: string[] = [];
  for (const [group, ids] of grouped) {
    const wrapped = wrapList(ids, available);
    lines.push(`${" ".repeat(indent)}${styleText("dim", group.padEnd(width))}  ${wrapped[0]}`);
    for (const line of wrapped.slice(1)) {
      lines.push(`${" ".repeat(indent + width + 2)}${line}`);
    }
  }
  for (const line of lines) write(line, false);
}

export function printErrorDetails(error: unknown, force = false): void {
  if (mode === "off" && !force) return;
  const message = error instanceof Error ? error.message : String(error);
  const stack = error instanceof Error ? error.stack : undefined;
  if (mode === "off") {
    // A forced error must be visible even when normal logging is disabled.
    console.error(`${styleText("red", "✗")} ${message}`);
    if (stack) console.error(styleText("dim", stack));
    return;
  }
  if (mode === "json") {
    emitLog("error", "run.error", { message, stack });
    return;
  }
  printError(message);
  if (stack) console.error(styleText("dim", stack));
}

function wrapList(items: string[], width: number): string[] {
  const lines: string[] = [];
  let current = "";
  for (const item of items) {
    const next = current ? `${current}, ${item}` : item;
    if (next.length > width && current) {
      lines.push(current);
      current = item;
    } else {
      current = next;
    }
  }
  if (current) lines.push(current);
  return lines;
}

import { clearLine, cursorTo } from "node:readline";
import { styleText } from "node:util";

import { emitLog, getLogMode, setProgressRedraw } from "./log.ts";

export interface ProgressReporter {
  update(current: number, item?: string): void;
  /** Stops the bar without reporting completion; safe to call after `done`. */
  close(): void;
  done(data?: Record<string, unknown>): void;
}

interface ProgressOptions {
  stage: string;
  total: number;
  unit: string;
  indent?: number;
}

/** Repaint rate while the bar is active; also picks up terminal resizes. */
const REFRESH_MS = 100;
const DISABLE_WRAP = "\x1b[?7l";
const ENABLE_WRAP = "\x1b[?7h";

function write(text: string): void {
  process.stderr.write(text);
}

export function startProgress(options: ProgressOptions): ProgressReporter {
  const mode = getLogMode();
  const started = Date.now();
  const total = Math.max(0, options.total);
  const label = options.stage;
  const indent = " ".repeat(options.indent ?? 2);
  const active = mode === "text" && process.stderr.isTTY === true;
  let current = 0;
  let currentItem: string | undefined;
  let lastUpdate = 0;
  let completed = false;
  let lastLine = "";
  let timer: ReturnType<typeof setInterval> | undefined;

  const line = (): string => {
    const columns = process.stderr.columns || 80;
    // cli-progress treated a zero total as complete; keep that behaviour.
    const progress = total === 0 ? 1 : Math.min(1, current / total);
    const percent = `${Math.round(progress * 100)}%`;
    const value = `${current.toLocaleString("en-US")}/${total.toLocaleString("en-US")}`;
    const fullMiddle = ` ${percent} ${value} ${options.unit}`;
    let prefix = `${indent}${label} `;
    // On narrow terminals drop the counts/unit, then the label, before overflowing.
    let middle = prefix.length + 1 + fullMiddle.length > columns - 1 ? ` ${percent}` : fullMiddle;
    if (prefix.length + 1 + middle.length > columns - 1) prefix = `${label} `;
    if (prefix.length + 1 + middle.length > columns - 1) prefix = "";
    const width = Math.max(1, Math.min(24, columns - 1 - prefix.length - middle.length - 1));
    const filled = Math.round(width * progress);
    const graphic = `${styleText("cyan", "█".repeat(filled))}${styleText("dim", "░".repeat(width - filled))}`;
    const room = columns - 1 - prefix.length - middle.length - width - 3;
    const item = currentItem && room > 0 ? ` · ${String(currentItem).slice(0, room)}` : "";
    return `${prefix}${graphic}${middle}${item}`;
  };

  const paint = (force = false): void => {
    if (!active || completed) return;
    const next = line();
    if (!force && next === lastLine) return;
    cursorTo(process.stderr, 0);
    write(next);
    clearLine(process.stderr, 1);
    lastLine = next;
  };

  if (active) {
    // Keep an overlong narrow-terminal line on one row instead of wrapping into many bars.
    write(DISABLE_WRAP);
    paint(true);
    timer = setInterval(() => paint(), REFRESH_MS);
    setProgressRedraw(() => paint(true));
  }

  if (mode === "json") {
    emitLog("info", "stage.start", { stage: options.stage, total, unit: options.unit });
  }

  const close = (): void => {
    if (completed) return;
    completed = true;
    if (timer !== undefined) {
      clearInterval(timer);
      timer = undefined;
    }
    setProgressRedraw(undefined);
    if (active) {
      write(ENABLE_WRAP);
      cursorTo(process.stderr, 0);
      clearLine(process.stderr, 0);
      lastLine = "";
    }
  };

  return {
    update(value, item) {
      if (completed) return;
      current = Math.max(0, Math.min(total, value));
      if (mode === "json") {
        const now = Date.now();
        if (current < total && lastUpdate !== 0 && now - lastUpdate < 500) return;
        lastUpdate = now;
        emitLog("info", "stage.progress", {
          stage: options.stage,
          current,
          total,
          unit: options.unit,
          ...(item !== undefined ? { item } : {}),
        });
        return;
      }
      if (!active) return;
      // An omitted item keeps the last one, matching cli-progress payload merging.
      if (item !== undefined && item !== currentItem) {
        currentItem = item;
        paint(true);
      }
    },
    close,
    done(data = {}) {
      if (completed) return;
      const durationMs = Date.now() - started;
      close();
      if (mode === "json") {
        emitLog("info", "stage.done", {
          stage: options.stage,
          durationMs,
          count: current,
          total,
          unit: options.unit,
          ...data,
        });
        return;
      }
      if (mode === "text") {
        process.stderr.write(
          `${indent}${label}: ${current.toLocaleString("en-US")}/${total.toLocaleString("en-US")} ${options.unit} · ${formatDuration(durationMs)}\n`,
        );
      }
    },
  };
}

function formatSeconds(seconds: number): string {
  if (seconds < 1) return "<1s";
  if (seconds < 60) return `${Math.ceil(seconds)}s`;
  return `${Math.floor(seconds / 60)}m ${Math.ceil(seconds % 60)}s`;
}

export function formatDuration(milliseconds: number): string {
  const seconds = milliseconds / 1000;
  if (seconds < 10) return `${seconds.toFixed(1)}s`;
  return formatSeconds(seconds);
}

import { describe, expect, test } from "bun:test";
import fs from "node:fs";
import path from "node:path";

import { BLOCK_PROPERTIES } from "#features/blocks/properties";
import { EFFECT_PROPERTIES } from "#features/effects/properties";
import { ENTITY_PROPERTIES } from "#features/entities/properties";
import { ITEM_PROPERTIES } from "#features/items/properties";
import { POTION_PROPERTIES } from "#features/potions/properties";

const ROOT = path.resolve(import.meta.dir, "..");
const DOCS = path.join(ROOT, "docs");

function readDoc(name: string): string {
  return fs.readFileSync(path.join(DOCS, name), "utf8");
}

function hasField(text: string, id: string): boolean {
  return new RegExp(`\\b${id}\\b`).test(text);
}

describe("documentation coverage", () => {
  for (const [domain, table] of [
    ["blocks", BLOCK_PROPERTIES],
    ["items", ITEM_PROPERTIES],
    ["entities", ENTITY_PROPERTIES],
    ["effects", EFFECT_PROPERTIES],
    ["potions", POTION_PROPERTIES],
  ] as const) {
    test(`${domain}.md documents every property`, () => {
      const text = readDoc(`${domain}.md`);
      const missing = Object.keys(table).filter(id => !hasField(text, id));
      expect(missing).toEqual([]);
    });
  }

  test("documentation links resolve", () => {
    const files = [
      path.join(ROOT, "README.md"),
      ...fs
        .readdirSync(DOCS)
        .filter(name => name.endsWith(".md"))
        .map(name => path.join(DOCS, name)),
    ];
    const broken: string[] = [];
    for (const file of files) {
      const text = fs.readFileSync(file, "utf8");
      for (const match of text.matchAll(/\]\(([^)]+)\)/g)) {
        const target = match[1]!;
        if (/^(?:[a-z]+:|\/|#)/i.test(target)) continue;
        const withoutAnchor = target.split("#")[0]!;
        if (!fs.existsSync(path.resolve(path.dirname(file), withoutAnchor))) {
          broken.push(`${path.relative(ROOT, file)} -> ${target}`);
        }
      }
    }
    expect(broken).toEqual([]);
  });
});

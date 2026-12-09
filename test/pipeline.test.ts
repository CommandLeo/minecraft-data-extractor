import { describe, expect, test } from "bun:test";

import AdmZip from "adm-zip";

import { resolveClasses, scopeSelection, selectModules, type FeatureModule } from "#core/pipeline/module";

type Row = Record<string, unknown>;

function module(id: string, requires: string[] = [], implicit = false): FeatureModule<Row> {
  return { id, group: "block", properties: [], requires, implicit, create: () => ({}) };
}

describe("feature selection", () => {
  const modules = [module("base"), module("a", ["base"]), module("b", ["a"]), module("other")];

  test("pulls dependencies for --only", () => {
    expect(selectModules(modules, { only: "b" }).map(m => m.id)).toEqual(["base", "a", "b"]);
  });

  test("disables dependents of a disabled feature", () => {
    expect(selectModules(modules, { disable: "base" }).map(m => m.id)).toEqual(["other"]);
  });

  test("keeps an explicitly disabled dependency disabled under --only", () => {
    expect(selectModules(modules, { only: "b", disable: "base" }).map(m => m.id)).toEqual([]);
  });

  test("supports wildcards", () => {
    expect(selectModules(modules, { only: "b*" }).map(m => m.id)).toEqual(["base", "a", "b"]);
  });

  test("keeps implicit modules", () => {
    const withImplicit = [...modules, module("implicit", [], true)];
    expect(selectModules(withImplicit, { only: "other" }).map(m => m.id)).toEqual(["other", "implicit"]);
  });

  test("rejects unknown features", () => {
    expect(() => selectModules(modules, { only: "nope" })).toThrow("Unknown feature");
  });
});

describe("combined feature selection", () => {
  const blocks = [module("block.a"), module("block.registry", [], true)];
  const items = [module("item.a"), module("item.registry", [], true)];
  const all = [...blocks, ...items] as unknown as FeatureModule<unknown>[];

  test("scopes only to the modules that own the id", () => {
    expect(scopeSelection(blocks, { only: "block.a" }, all)).toEqual({
      only: "block.a",
      enable: undefined,
      disable: undefined,
    });
    expect(scopeSelection(items, { only: "block.a" }, all)).toBeNull();
  });

  test("expands wildcards and all", () => {
    expect(scopeSelection(blocks, { only: "block.*" }, all)?.only).toBe("block.a,block.registry");
    expect(scopeSelection(items, { only: "all" }, all)?.only).toBe("item.a");
  });

  test("scopes enable and disable", () => {
    expect(scopeSelection(items, { enable: "block.a,item.a", disable: "block.registry" }, all)).toEqual({
      only: undefined,
      enable: "item.a",
      disable: undefined,
    });
  });

  test("still rejects unknown ids", () => {
    expect(() => scopeSelection(blocks, { only: "nope" }, all)).toThrow("Unknown feature");
  });
});

describe("class version ranges", () => {
  const zip = new AdmZip();
  zip.addFile("test/Modern.class", Buffer.from(""));
  zip.addFile("test/Legacy.class", Buffer.from(""));

  const versioned: FeatureModule<Row> = {
    id: "versioned",
    group: "item",
    properties: [],
    classes: [
      { key: "modern", names: ["test/Modern"], minDataVersion: 5003 },
      { key: "legacy", names: ["test/Legacy"], maxDataVersion: 5002 },
    ],
    create: () => ({}),
  };

  test("resolves only classes inside the data version range", () => {
    const modules = [versioned] as unknown as FeatureModule<unknown>[];
    expect(resolveClasses(zip, modules, 4903).names).toEqual(new Map([["legacy", "test/Legacy"]]));
    expect(resolveClasses(zip, modules, 5002).names).toEqual(new Map([["legacy", "test/Legacy"]]));
    expect(resolveClasses(zip, modules, 5003).names).toEqual(new Map([["modern", "test/Modern"]]));
  });
});

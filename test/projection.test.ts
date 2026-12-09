import { describe, expect, test } from "bun:test";

import type { FeatureModule } from "#core/pipeline/module";
import type { PropertyTable } from "#core/pipeline/property";
import { projectRows } from "#core/pipeline/runner";

interface Row {
  id: string;
  name: string;
  score?: number | null;
  tags?: string[];
  note?: string | null;
}

const table: PropertyTable<Row> = {
  id: { name: "Id", kind: "string" },
  name: { name: "Name", kind: "string" },
  score: { name: "Score", kind: "number", nullable: true },
  tags: { name: "Tags", kind: "string[]", nullable: true },
  note: { name: "Note", kind: "string" },
};

const module: FeatureModule<Row> = {
  id: "row.fields",
  group: "block",
  properties: ["score", "tags", "note"],
  create: () => ({}),
};

const order: (keyof Row)[] = ["id", "name", "score", "tags", "note"];

describe("row projection", () => {
  test("fills nullable fields with null and empty arrays", () => {
    const rows = projectRows<Row>(
      [{ id: "a", name: "A" }],
      [module],
      new Set([module.id]),
      ["id", "name"],
      order,
      table,
    );
    expect(rows[0]).toEqual({ id: "a", name: "A", score: null, tags: [] });
  });

  test("keeps written values and omits non-nullable fields that were not written", () => {
    const rows = projectRows<Row>(
      [{ id: "a", name: "A", score: 5, tags: ["x"] }],
      [module],
      new Set([module.id]),
      ["id", "name"],
      order,
      table,
    );
    expect(rows[0]).toEqual({ id: "a", name: "A", score: 5, tags: ["x"] });
  });

  test("omits every module field when the module is disabled", () => {
    const rows = projectRows<Row>([{ id: "a", name: "A" }], [module], new Set(), ["id", "name"], order, table);
    expect(rows[0]).toEqual({ id: "a", name: "A" });
  });

  test("rejects a module that writes a property missing from the table", () => {
    const broken = { ...module, properties: ["missing"] } as unknown as FeatureModule<Row>;
    expect(() => projectRows<Row>([], [broken], new Set([broken.id]), ["id"], order, table)).toThrow(
      "feature 'row.fields' writes unknown property 'missing'",
    );
  });
});

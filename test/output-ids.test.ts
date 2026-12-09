import { describe, expect, test } from "bun:test";

import type { FeatureModule } from "#core/pipeline/module";
import type { PropertyTable } from "#core/pipeline/property";
import { projectRows } from "#core/pipeline/runner";
import { stripMinecraftNamespace, stripMinecraftNamespaces } from "#core/tags";

describe("stripMinecraftNamespace", () => {
  test("handles ids, tag references and predicates", () => {
    expect(stripMinecraftNamespace("minecraft:oak_planks")).toBe("oak_planks");
    expect(stripMinecraftNamespace("#minecraft:wooden_tool_materials")).toBe("#wooden_tool_materials");
    expect(stripMinecraftNamespace("block=minecraft:hopper")).toBe("block=hopper");
    expect(stripMinecraftNamespace("tag=minecraft:supports_cactus")).toBe("tag=supports_cactus");
    expect(stripMinecraftNamespace("fluidTag=minecraft:supports_sugar_cane_adjacently")).toBe(
      "fluidTag=supports_sugar_cane_adjacently",
    );
  });

  test("leaves bare ids, other namespaces and plain predicates alone", () => {
    expect(stripMinecraftNamespace("oak_planks")).toBe("oak_planks");
    expect(stripMinecraftNamespace("other:block")).toBe("other:block");
    expect(stripMinecraftNamespace("self")).toBe("self");
    expect(stripMinecraftNamespace("light>=8")).toBe("light>=8");
  });
});

describe("stripMinecraftNamespaces", () => {
  test("walks nested condition maps", () => {
    expect(
      stripMinecraftNamespaces({
        "half=lower": [[{ relation: "below", predicate: "tag=minecraft:supports_sugar_cane" }]],
      }),
    ).toEqual({ "half=lower": [[{ relation: "below", predicate: "tag=supports_sugar_cane" }]] });
  });
});

describe("projectRows namespaced ids", () => {
  interface Row {
    id: string;
    name: string;
    tags: string[];
    conditions: unknown;
  }

  const modules = [
    { id: "test", group: "test", properties: ["id", "tags", "conditions"], create: () => ({ apply() {} }) },
  ] as unknown as FeatureModule<Row>[];
  const table: PropertyTable<Row> = {
    id: { name: "ID", kind: "string", ids: true },
    name: { name: "Name", kind: "string" },
    tags: { name: "Tags", kind: "string[]", ids: true },
    conditions: { name: "Conditions", kind: "object", ids: true },
  };
  const rows: Row[] = [
    {
      id: "minecraft:oak_planks",
      name: "Oak Planks",
      tags: ["minecraft:planks"],
      conditions: { "half=lower": [[{ relation: "below", predicate: "tag=minecraft:supports_cactus" }]] },
    },
  ];
  const project = (namespacedIds: boolean) =>
    projectRows(
      rows,
      modules,
      new Set(["test"]),
      ["id", "name"],
      ["id", "name", "tags", "conditions"],
      table,
      namespacedIds,
    );

  test("strips the default namespace by default", () => {
    expect(project(false)).toEqual([
      {
        id: "oak_planks",
        name: "Oak Planks",
        tags: ["planks"],
        conditions: { "half=lower": [[{ relation: "below", predicate: "tag=supports_cactus" }]] },
      },
    ]);
  });

  test("keeps the current output when namespaced ids are requested", () => {
    expect(project(true)).toEqual(rows);
  });
});

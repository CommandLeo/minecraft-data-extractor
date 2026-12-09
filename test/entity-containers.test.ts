import { describe, expect, test } from "bun:test";

import AdmZip from "adm-zip";

import { getClassHierarchy } from "#core/classfile";
import type { ModuleContext } from "#core/pipeline/module";
import { entityFlagsModule } from "#features/entities/modules/flags";
import type { EntityRowState } from "#features/entities/types";
import type { EntityData } from "#types/entity";

import { addClass } from "./class-file.ts";

const PREFIX = "net/minecraft/world/entity/";
const ENTITY = `${PREFIX}Entity`;
const CONTAINER = "net/minecraft/world/Container";

function buildZip(): AdmZip {
  const zip = new AdmZip();
  addClass(zip, ENTITY, "java/lang/Object");
  addClass(zip, `${PREFIX}vehicle/ContainerEntity`, "java/lang/Object", [], [CONTAINER]);
  addClass(
    zip,
    `${PREFIX}vehicle/minecart/AbstractMinecartContainer`,
    "java/lang/Object",
    [],
    [`${PREFIX}vehicle/ContainerEntity`],
  );
  addClass(zip, `${PREFIX}vehicle/minecart/MinecartChest`, `${PREFIX}vehicle/minecart/AbstractMinecartContainer`);
  addClass(
    zip,
    `${PREFIX}vehicle/minecart/MinecartHopper`,
    ENTITY,
    [],
    ["net/minecraft/world/level/block/entity/Hopper"],
  );
  addClass(zip, "net/minecraft/world/level/block/entity/Hopper", "java/lang/Object", [], [CONTAINER]);
  addClass(zip, `${PREFIX}monster/Zombie`, ENTITY);
  return zip;
}

const zip = buildZip();
const hierarchy = getClassHierarchy(zip, PREFIX);
const ctx = { zip, data: () => ({ hierarchy }) } as unknown as ModuleContext;
const impl = entityFlagsModule.create(ctx);

function hasContainer(simple: string | null): boolean | undefined {
  const row = {} as EntityData;
  const candidate = {
    internalClass: simple === null ? null : hierarchy.internalName(simple),
    fireImmune: false,
    summonable: true,
    savedOnReload: true,
    hazardTags: [],
  };
  impl.apply?.(row, ctx, { candidate } as unknown as EntityRowState);
  return row.hasContainer;
}

describe("entity containers", () => {
  test("recognizes container entities through the class chain and outside the hierarchy", () => {
    expect(hasContainer("MinecartChest")).toBe(true);
    expect(hasContainer("MinecartHopper")).toBe(true);
  });

  test("rejects other entities and missing classes", () => {
    expect(hasContainer("Zombie")).toBe(false);
    expect(hasContainer(null)).toBe(false);
  });
});

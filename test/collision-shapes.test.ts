import { describe, expect, test } from "bun:test";

import AdmZip from "adm-zip";

import { createSources } from "#features/blocks/shapes/sources";
import { collisionShapeClassRefs } from "#features/shared/collision-shapes";

const PREFIX = "net/minecraft/world/level/block/";

function u2(value: number): Buffer {
  const buffer = Buffer.alloc(2);
  buffer.writeUInt16BE(value);
  return buffer;
}

/** Minimal class file: only the constant pool and header needed by the extractor. */
function classFile(name: string, superName: string | null, methods: string[] = [], interfaces: string[] = []): Buffer {
  const strings = [...new Set([name, ...(superName ? [superName] : []), ...interfaces, ...methods, "()V"])];
  const stringIndex = new Map(strings.map((value, index) => [value, index + 1]));
  const classes = [name, ...(superName ? [superName] : []), ...interfaces];
  const classIndex = new Map(classes.map((value, index) => [value, strings.length + index + 1]));

  const pool: Buffer[] = [u2(strings.length + classes.length + 1)];
  for (const value of strings) pool.push(Buffer.from([1]), u2(Buffer.byteLength(value)), Buffer.from(value));
  for (const value of classes) pool.push(Buffer.from([7]), u2(stringIndex.get(value)!));

  const body: Buffer[] = [
    u2(0x0001),
    u2(classIndex.get(name)!),
    u2(superName ? classIndex.get(superName)! : 0),
    u2(interfaces.length),
    ...interfaces.map(value => u2(classIndex.get(value)!)),
    u2(0),
    u2(methods.length),
  ];
  for (const method of methods) {
    body.push(u2(0x0001), u2(stringIndex.get(method)!), u2(stringIndex.get("()V")!), u2(0));
  }
  body.push(u2(0));

  return Buffer.concat([Buffer.from([0xca, 0xfe, 0xba, 0xbe]), u2(0), u2(65), ...pool, ...body]);
}

function add(
  zip: AdmZip,
  name: string,
  superName: string | null,
  methods: string[] = [],
  interfaces: string[] = [],
): void {
  zip.addFile(`${PREFIX}${name}.class`, classFile(`${PREFIX}${name}`, superName, methods, interfaces));
}

describe("collision shape class refs", () => {
  const zip = new AdmZip();
  const base = `${PREFIX}state/BlockBehaviour`;
  add(zip, "state/BlockBehaviour", "java/lang/Object", [
    "getShape",
    "getCollisionShape",
    "getOcclusionShape",
    "getLightDampening",
  ]);
  add(zip, "Block", base, ["getShapeForEachState"]);
  add(zip, "SimpleWaterloggedBlock", "java/lang/Object");
  add(zip, "SpongeBlock", `${PREFIX}Block`);
  add(zip, "BarrierBlock", `${PREFIX}Block`, [], [`${PREFIX}SimpleWaterloggedBlock`]);
  add(zip, "StemBlock", `${PREFIX}Block`, ["getShape"]);
  add(zip, "LeavesBlock", `${PREFIX}Block`, ["getLightDampening"]);

  const keys = new Set(collisionShapeClassRefs(zip).map(ref => ref.key));

  test("skips classes that only inherit BlockBehaviour's base shape", () => {
    expect(keys.has(`${PREFIX}SpongeBlock`)).toBe(false);
  });

  test("keeps classes that declare a shape or light method", () => {
    expect(keys.has(`${PREFIX}StemBlock`)).toBe(true);
    expect(keys.has(`${PREFIX}LeavesBlock`)).toBe(true);
  });

  test("keeps waterlogged classes for the grass state schema", () => {
    expect(keys.has(`${PREFIX}BarrierBlock`)).toBe(true);
  });
});

describe("class source names", () => {
  test("prefers block and minecraft classes for simple names", () => {
    const zip = new AdmZip();
    zip.addFile("net/minecraft/world/level/block/Block.class", Buffer.alloc(0));
    zip.addFile("net/minecraft/world/phys/ClipContext$Block.class", Buffer.alloc(0));
    zip.addFile("net/minecraft/core/Direction$Axis.class", Buffer.alloc(0));
    zip.addFile("com/mojang/math/Axis.class", Buffer.alloc(0));
    const blocks = "package net.minecraft.world.level.block; import net.minecraft.core.Direction.Axis; class Blocks {}";
    const sources = createSources({
      zip,
      source: name => (name === "net/minecraft/world/level/block/Blocks" ? blocks : undefined),
    });

    expect(sources.internalName("Block")).toBe("net/minecraft/world/level/block/Block");
    expect(sources.internalName("Axis")).toBe("net/minecraft/core/Direction$Axis");
  });
});

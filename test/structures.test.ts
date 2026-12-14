import { describe, expect, test } from "bun:test";
import { gzipSync } from "node:zlib";

import AdmZip from "adm-zip";

import type { ModuleContext } from "#core/pipeline/module";
import { structuresModule } from "#features/shared/structures";
import type { StructureData } from "#features/shared/structures";

type NbtValue = string | number | NbtValue[] | { [key: string]: NbtValue };

function tagOf(value: NbtValue): number {
  if (typeof value === "string") return 8;
  if (typeof value === "number") return 3;
  return Array.isArray(value) ? 9 : 10;
}

function named(tag: number, name: string): Buffer {
  const nameBytes = Buffer.from(name, "utf8");
  const head = Buffer.alloc(3);
  head.writeUInt8(tag, 0);
  head.writeUInt16BE(nameBytes.length, 1);
  return Buffer.concat([head, nameBytes]);
}

function payload(value: NbtValue, out: Buffer[]): void {
  if (typeof value === "string") {
    const bytes = Buffer.from(value, "utf8");
    const length = Buffer.alloc(2);
    length.writeUInt16BE(bytes.length);
    out.push(length, bytes);
    return;
  }
  if (typeof value === "number") {
    const number = Buffer.alloc(4);
    number.writeInt32BE(value);
    out.push(number);
    return;
  }
  if (Array.isArray(value)) {
    const head = Buffer.alloc(5);
    head.writeUInt8(value.length === 0 ? 0 : tagOf(value[0] as NbtValue), 0);
    head.writeUInt32BE(value.length, 1);
    out.push(head);
    for (const item of value) payload(item, out);
    return;
  }
  for (const [key, item] of Object.entries(value)) {
    out.push(named(tagOf(item), key));
    payload(item, out);
  }
  out.push(Buffer.from([0]));
}

function template(root: Record<string, NbtValue>): Buffer {
  const out: Buffer[] = [named(10, "")];
  payload(root, out);
  return gzipSync(Buffer.concat(out));
}

function context(files: Record<string, Buffer | string>): ModuleContext {
  const zip = new AdmZip();
  for (const [name, data] of Object.entries(files)) zip.addFile(name, Buffer.from(data));
  return { zip } as unknown as ModuleContext;
}

function read(files: Record<string, Buffer | string>): StructureData {
  return structuresModule.create(context(files)).data as StructureData;
}

const templatePath = "data/minecraft/structure/test/pot.nbt";
const processorPath = "data/minecraft/worldgen/processor_list/archaeology.json";

describe("shared.structures", () => {
  test("reads palettes, final states and processor outputs", () => {
    const pot = template({
      DataVersion: 5136,
      palette: [
        { id: "minecraft:oak_planks", properties: { facing: "north" } },
        { id: "minecraft:air" },
        { id: "minecraft:jigsaw" },
        { Name: "minecraft:stone" },
      ],
      blocks: [
        {
          pos: [0, 0, 0],
          nbt: {
            final_state: "minecraft:copper_bulb[lit=true]",
            CustomData: { Foo: "bar" },
          },
        },
        { nbt: { Items: [{ id: "minecraft:wooden_shovel" }] } },
      ],
      entities: [{ nbt: { Item: { id: "minecraft:elytra" } } }],
    });
    const processor = JSON.stringify({
      processors: [
        {
          processor_type: "minecraft:rule",
          rules: [
            {
              input_predicate: { block: "minecraft:gravel", predicate_type: "minecraft:random_block_match" },
              output_state: "minecraft:crying_obsidian",
            },
          ],
        },
        {
          processor_type: "minecraft:capped",
          delegate: {
            processor_type: "minecraft:rule",
            rules: [
              { output_state: "minecraft:mossy_stone_bricks" },
              { output_state: { id: "minecraft:brown_stained_glass_pane" } },
            ],
          },
        },
      ],
    });

    const data = read({ [templatePath]: pot, [processorPath]: processor });

    expect([...data.blocks].toSorted()).toEqual([
      "minecraft:brown_stained_glass_pane",
      "minecraft:copper_bulb",
      "minecraft:crying_obsidian",
      "minecraft:mossy_stone_bricks",
      "minecraft:oak_planks",
      "minecraft:stone",
    ]);
  });

  test("skips datapack templates and malformed entries", () => {
    const data = read({
      "data/minecraft/datapacks/pack/data/minecraft/structure/skip.nbt": template({
        palette: [{ id: "minecraft:diamond_block" }],
      }),
      [templatePath]: "not gzip",
    });

    expect(data.blocks.size).toBe(0);
  });
});

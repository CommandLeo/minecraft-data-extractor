import type AdmZip from "adm-zip";

function u2(value: number): Buffer {
  const buffer = Buffer.alloc(2);
  buffer.writeUInt16BE(value);
  return buffer;
}

const BLOCKS = "net/minecraft/world/level/block/Blocks";
const BLOCK_TAGS = "net/minecraft/tags/BlockTags";
const BLOCK_DESCRIPTOR = "Lnet/minecraft/world/level/block/Block;";

/** Minimal class file: only the constant pool and header needed by the extractor. */
function classFile(
  name: string,
  superName: string | null,
  methods: string[] = [],
  interfaces: string[] = [],
  blockRefs: string[] = [],
  tagRefs: string[] = [],
): Buffer {
  const refs = [
    ...blockRefs.map(field => ({ owner: BLOCKS, field })),
    ...tagRefs.map(field => ({ owner: BLOCK_TAGS, field })),
  ];
  const strings = [
    ...new Set([
      name,
      ...(superName ? [superName] : []),
      ...interfaces,
      ...methods,
      "()V",
      ...(refs.length > 0 ? [BLOCKS, BLOCK_TAGS, ...refs.map(ref => ref.field), BLOCK_DESCRIPTOR] : []),
    ]),
  ];
  const stringIndex = new Map(strings.map((value, index) => [value, index + 1]));
  const classes = [
    name,
    ...(superName ? [superName] : []),
    ...interfaces,
    ...(refs.length > 0 ? [BLOCKS, BLOCK_TAGS] : []),
  ];
  const classIndex = new Map(classes.map((value, index) => [value, strings.length + index + 1]));

  const pool: Buffer[] = [];
  for (const value of strings) pool.push(Buffer.from([1]), u2(Buffer.byteLength(value)), Buffer.from(value));
  for (const value of classes) pool.push(Buffer.from([7]), u2(stringIndex.get(value)!));

  // One NameAndType plus one Fieldref per referenced Blocks field.
  const nameAndTypeIndex = strings.length + classes.length + 1;
  for (const ref of refs) {
    pool.push(Buffer.from([12]), u2(stringIndex.get(ref.field)!), u2(stringIndex.get(BLOCK_DESCRIPTOR)!));
  }
  for (let i = 0; i < refs.length; i++) {
    pool.push(Buffer.from([9]), u2(classIndex.get(refs[i]!.owner)!), u2(nameAndTypeIndex + i));
  }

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

  return Buffer.concat([
    Buffer.from([0xca, 0xfe, 0xba, 0xbe]),
    u2(0),
    u2(65),
    u2(strings.length + classes.length + refs.length * 2 + 1),
    ...pool,
    ...body,
  ]);
}

/** Adds a class file under its internal name. */
export function addClass(
  zip: AdmZip,
  name: string,
  superName: string | null,
  methods: string[] = [],
  interfaces: string[] = [],
  blockRefs: string[] = [],
  tagRefs: string[] = [],
): void {
  zip.addFile(`${name}.class`, classFile(name, superName, methods, interfaces, blockRefs, tagRefs));
}

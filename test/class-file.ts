import type AdmZip from "adm-zip";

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

/** Adds a class file under its internal name. */
export function addClass(
  zip: AdmZip,
  name: string,
  superName: string | null,
  methods: string[] = [],
  interfaces: string[] = [],
): void {
  zip.addFile(`${name}.class`, classFile(name, superName, methods, interfaces));
}

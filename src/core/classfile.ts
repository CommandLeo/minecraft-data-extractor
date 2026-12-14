import type { Jar } from "#core/zip";

interface JavaField {
  name: string;
  descriptor: string;
  access: number;
}

export interface JavaClassHeader {
  thisClass: string | null;
  superClass: string | null;
  interfaces: string[];
  methodNames: Set<string>;
  fields: JavaField[];
  /** `Blocks.X` field references, in constant-pool order; empty when the class reads no block constant. */
  blockFieldRefs: string[];
  /** `BlockTags.X` field references: tags the class reads, empty when it reads none. */
  blockTagRefs: string[];
  /** UTF-8 constant-pool entries; used as a cheap fingerprint for class bodies. */
  strings?: Set<string>;
}

type ConstantPoolEntry = null | { tag: number; str?: string; nameIndex?: number; first?: number; second?: number };

/** Sequential reader for the class-file structures we need. */
class ClassFileReader {
  private offset = 0;
  private readonly buffer: Buffer;

  constructor(buffer: Buffer) {
    this.buffer = buffer;
  }

  u1(): number {
    return this.buffer.readUInt8(this.offset++);
  }

  u2(): number {
    const value = this.buffer.readUInt16BE(this.offset);
    this.offset += 2;
    return value;
  }

  u4(): number {
    const value = this.buffer.readUInt32BE(this.offset);
    this.offset += 4;
    return value;
  }

  skip(length: number): void {
    this.offset += length;
  }

  utf8(length: number): string {
    const value = this.buffer.toString("utf8", this.offset, this.offset + length);
    this.offset += length;
    return value;
  }
}

/**
 * Reads just the constant pool and class header from a .class file.
 * Decompiling every class just to inspect extends/implements would be much slower.
 */
function parseJavaClassHeader(buf: Buffer): JavaClassHeader {
  const reader = new ClassFileReader(buf);
  reader.skip(8); // magic, minor_version, major_version
  const constantPool = readConstantPool(reader);

  reader.skip(2); // access_flags
  const thisClass = classNameAt(constantPool, reader.u2());
  const superClass = classNameAt(constantPool, reader.u2());

  const interfaceCount = reader.u2();
  const interfaces: string[] = [];
  for (let i = 0; i < interfaceCount; i++) {
    const iface = classNameAt(constantPool, reader.u2());
    if (iface) interfaces.push(iface);
  }

  const fields = readFields(reader, constantPool);
  const methodNames = readMethodNames(reader, constantPool);
  const strings = new Set(constantPool.flatMap(entry => (entry?.tag === 1 && entry.str ? [entry.str] : [])));
  return {
    thisClass,
    superClass,
    interfaces,
    methodNames,
    fields,
    ...fieldRefs(constantPool),
    strings,
  };
}

function readFields(reader: ClassFileReader, entries: ConstantPoolEntry[]): JavaField[] {
  const fields: JavaField[] = [];
  const count = reader.u2();
  for (let i = 0; i < count; i++) {
    const access = reader.u2();
    const nameIndex = reader.u2();
    const descriptorIndex = reader.u2();
    const name = entries[nameIndex]?.str ?? "";
    const descriptor = entries[descriptorIndex]?.str ?? "";
    if (name) fields.push({ name, descriptor, access });
    skipAttributes(reader);
  }
  return fields;
}

function readMethodNames(reader: ClassFileReader, entries: ConstantPoolEntry[]): Set<string> {
  const names = new Set<string>();
  const count = reader.u2();
  for (let i = 0; i < count; i++) {
    reader.skip(2); // access_flags
    const nameIndex = reader.u2();
    reader.skip(2); // descriptor_index
    const name = entries[nameIndex]?.str;
    if (name) names.add(name);
    skipAttributes(reader);
  }
  return names;
}

function skipAttributes(reader: ClassFileReader): void {
  const count = reader.u2();
  for (let i = 0; i < count; i++) {
    reader.skip(2); // attribute_name_index
    reader.skip(reader.u4());
  }
}

function readConstantPool(reader: ClassFileReader): ConstantPoolEntry[] {
  const count = reader.u2();
  const entries: ConstantPoolEntry[] = [null];

  for (let i = 1; i < count; i++) {
    const tag = reader.u1();
    switch (tag) {
      case 1: {
        // Utf8
        const length = reader.u2();
        entries.push({ tag, str: reader.utf8(length) });
        break;
      }
      case 7: // Class
        entries.push({ tag, nameIndex: reader.u2() });
        break;
      case 3: // Integer
      case 4: // Float
        reader.skip(4);
        entries.push({ tag });
        break;
      case 5: // Long
      case 6: // Double
        reader.skip(8);
        entries.push({ tag });
        entries.push(null); // takes two constant-pool slots
        i++;
        break;
      case 8: // String
        reader.skip(2);
        entries.push({ tag });
        break;
      case 9: // Fieldref
      case 10: // Methodref
      case 11: // InterfaceMethodref
      case 12: {
        // NameAndType
        const first = reader.u2();
        const second = reader.u2();
        entries.push({ tag, first, second });
        break;
      }
      case 15: // MethodHandle
        reader.skip(3);
        entries.push({ tag });
        break;
      case 16: // MethodType
      case 19: // Module
      case 20: // Package
        reader.skip(2);
        entries.push({ tag });
        break;
      case 17: // Dynamic
      case 18: // InvokeDynamic
        reader.skip(4);
        entries.push({ tag });
        break;
      default:
        throw new Error(`Unknown class-file constant pool tag ${tag}`);
    }
  }

  return entries;
}

const BLOCKS_CLASS = "net/minecraft/world/level/block/Blocks";
const BLOCK_TAGS_CLASS = "net/minecraft/tags/BlockTags";

/** `Blocks` and `BlockTags` field names the class file reads, without decompiling it. */
function fieldRefs(entries: ConstantPoolEntry[]): { blockFieldRefs: string[]; blockTagRefs: string[] } {
  const blockFieldRefs: string[] = [];
  const blockTagRefs: string[] = [];
  for (const entry of entries) {
    if (entry?.tag !== 9 || entry.first === undefined || entry.second === undefined) continue;
    const owner = classNameAt(entries, entry.first);
    const names = owner === BLOCKS_CLASS ? blockFieldRefs : owner === BLOCK_TAGS_CLASS ? blockTagRefs : null;
    if (!names) continue;
    const nameAndType = entries[entry.second];
    const name = nameAndType?.tag === 12 ? entries[nameAndType.first ?? 0]?.str : undefined;
    if (name) names.push(name);
  }
  return { blockFieldRefs, blockTagRefs };
}

function classNameAt(entries: ConstantPoolEntry[], index: number): string | null {
  const entry = index ? entries[index] : null;
  const nameIndex = entry?.nameIndex;
  return nameIndex ? (entries[nameIndex]?.str ?? null) : null;
}

/**
 * Lazily indexes every top-level class under a package prefix and answers
 * interface questions through the superclass chain.
 */
const headerCache = new WeakMap<Jar, Map<string, JavaClassHeader | null>>();

/** Reads a single class header straight from the JAR. */
export function readJavaClassHeader(zip: Jar, internalName: string): JavaClassHeader | null {
  let byName = headerCache.get(zip);
  if (!byName) {
    byName = new Map();
    headerCache.set(zip, byName);
  }
  const cached = byName.get(internalName);
  if (cached !== undefined) return cached;

  const entry = zip.getEntry(`${internalName}.class`);
  let header: JavaClassHeader | null = null;
  if (entry) {
    try {
      header = parseJavaClassHeader(entry.getData());
    } catch {
      header = null;
    }
  }
  byName.set(internalName, header);
  return header;
}

const ACC_ENUM = 0x4000;

export function enumConstantNames(header: JavaClassHeader | null): string[] {
  if (!header) return [];
  return header.fields.filter(field => (field.access & ACC_ENUM) !== 0).map(field => field.name.toLowerCase());
}

export class ClassHierarchy {
  private readonly classes = new Map<string, JavaClassHeader>();
  private readonly bySimpleName = new Map<string, string>();

  constructor(
    private readonly zip: Jar,
    prefix: string,
  ) {
    for (const entry of zip.getEntries()) {
      if (!entry.entryName.startsWith(prefix) || !entry.entryName.endsWith(".class")) continue;
      if (entry.entryName.includes("$")) continue;
      const header = readJavaClassHeader(zip, entry.entryName.slice(0, -".class".length));
      if (!header?.thisClass) continue;
      this.classes.set(header.thisClass, header);
      const simple = header.thisClass.split("/").pop();
      if (simple) this.bySimpleName.set(simple, header.thisClass);
    }
  }

  isNonFullShape(className: string): boolean {
    return this.overridesMethod(className, "getCollisionShape") || this.overridesMethod(className, "getShape");
  }

  /** Internal name for a simple class name. */
  internalName(simpleName: string): string | undefined {
    return this.classes.has(simpleName) ? simpleName : this.bySimpleName.get(simpleName);
  }

  superClass(className: string): string | null {
    const info = this.classes.get(className) ?? this.classes.get(this.bySimpleName.get(className) ?? "");
    return info?.superClass ?? null;
  }

  methodNames(className: string): Set<string> | undefined {
    const info = this.classes.get(className) ?? this.classes.get(this.bySimpleName.get(className) ?? "");
    return info?.methodNames;
  }

  /** True when className extends targetClass, directly or through a superclass. */
  extendsClass(className: string, targetClass: string): boolean {
    for (const info of this.superChain(className)) {
      if (info.thisClass === targetClass) return true;
    }
    return false;
  }

  private *superChain(className: string): Generator<JavaClassHeader> {
    const visited = new Set<string>();
    let current: string | null = className;
    while (current && !visited.has(current)) {
      visited.add(current);
      const info = this.classes.get(current);
      if (!info) return;
      yield info;
      current = info.superClass;
    }
  }

  /** True when className or a superclass declares a field with this name. */
  // Called through ctx.classHierarchy; fallow cannot follow the context getter.
  // fallow-ignore-next-line unused-class-member
  hasField(className: string, fieldName: string): boolean {
    for (const info of this.superChain(className)) {
      if (info.fields.some(field => field.name === fieldName)) return true;
    }
    return false;
  }

  /** True when the class declares methodName above BlockBehaviour. */
  overridesMethod(className: string, methodName: string): boolean {
    const internalName = this.classes.has(className) ? className : this.bySimpleName.get(className);
    if (!internalName) return false;
    const base = "net/minecraft/world/level/block/state/BlockBehaviour";
    const declaringClass = this.methodDeclaringClass(internalName, methodName);
    return declaringClass !== null && declaringClass !== base;
  }

  private methodDeclaringClass(className: string, methodName: string): string | null {
    for (const info of this.superChain(className)) {
      if (info.methodNames.has(methodName)) return info.thisClass;
    }
    return null;
  }

  implementsInterface(className: string, targetInterface: string, visited = new Set<string>()): boolean {
    if (visited.has(className)) return false;
    visited.add(className);
    // Interfaces such as Container live outside the indexed prefix; read them on demand.
    const info = this.classes.get(className) ?? readJavaClassHeader(this.zip, className);
    if (!info) return false;
    if (info.interfaces.includes(targetInterface)) return true;
    for (const iface of info.interfaces) {
      if (this.implementsInterface(iface, targetInterface, visited)) return true;
    }
    return info.superClass ? this.implementsInterface(info.superClass, targetInterface, visited) : false;
  }

  /** Internal and simple names of every class implementing the interface. */
  // Called through ctx.classHierarchy; fallow cannot follow the context getter.
  // fallow-ignore-next-line unused-class-member
  classesImplementing(targetInterface: string): Set<string> {
    const result = new Set<string>();
    for (const name of this.classes.keys()) {
      if (!this.implementsInterface(name, targetInterface)) continue;
      result.add(name);
      const simple = name.split("/").pop();
      if (simple) result.add(simple);
    }
    return result;
  }

  entries(): Array<[string, JavaClassHeader]> {
    return [...this.classes.entries()];
  }
}

const hierarchies = new WeakMap<Jar, Map<string, ClassHierarchy>>();

/** One hierarchy per JAR and package prefix; modules share the parsed headers. */
export function getClassHierarchy(zip: Jar, prefix: string): ClassHierarchy {
  let byPrefix = hierarchies.get(zip);
  if (!byPrefix) {
    byPrefix = new Map();
    hierarchies.set(zip, byPrefix);
  }
  const cached = byPrefix.get(prefix);
  if (cached) return cached;
  const hierarchy = new ClassHierarchy(zip, prefix);
  byPrefix.set(prefix, hierarchy);
  return hierarchy;
}

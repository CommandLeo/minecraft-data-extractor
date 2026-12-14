import { gunzipSync } from "node:zlib";

/** What a compound currently being read means for the ids we collect. */
type Mode = "root" | "palette" | "block" | "nbt";

/**
 * Collects the block ids a structure template names without building a tree: palette entries and
 * jigsaw `final_state` strings. Numeric, array and property payloads are skipped by length, which
 * is most of the 43 MB of raw NBT.
 */
export function collectTemplateBlocks(buffer: Buffer, onBlock: (id: string) => void): void {
  const raw = buffer[0] === 0x1f && buffer[1] === 0x8b ? gunzipSync(buffer) : buffer;
  let offset = 0;
  const u1 = (): number => raw[offset++] as number;
  const u2 = (): number => {
    const value = raw.readUInt16BE(offset);
    offset += 2;
    return value;
  };
  const u4 = (): number => {
    const value = raw.readUInt32BE(offset);
    offset += 4;
    return value;
  };
  const text = (): string => {
    const length = u2();
    const value = raw.toString("utf8", offset, offset + length);
    offset += length;
    return value;
  };

  const skip = (tag: number): void => {
    switch (tag) {
      case 1:
        offset += 1;
        return;
      case 2:
        offset += 2;
        return;
      case 3:
      case 5:
        offset += 4;
        return;
      case 4:
      case 6:
        offset += 8;
        return;
      case 7: {
        const length = u4();
        offset += length;
        return;
      }
      case 8: {
        const length = u2();
        offset += length;
        return;
      }
      case 9: {
        const type = u1();
        const count = u4();
        for (let i = 0; i < count; i++) skip(type);
        return;
      }
      case 10: {
        for (;;) {
          const type = u1();
          if (type === 0) return;
          const length = u2();
          offset += length;
          skip(type);
        }
      }
      case 11: {
        const length = u4();
        offset += 4 * length;
        return;
      }
      case 12: {
        const length = u4();
        offset += 8 * length;
        return;
      }
      default:
        throw new Error(`unknown NBT tag ${tag}`);
    }
  };

  const list = (mode: Mode): void => {
    const type = u1();
    const count = u4();
    for (let i = 0; i < count; i++) {
      if (type === 10) compound(mode);
      else skip(type);
    }
  };

  const compound = (mode: Mode): void => {
    for (;;) {
      const tag = u1();
      if (tag === 0) return;
      const key = text();
      if (mode === "root") {
        if (tag === 9 && key === "palette") list("palette");
        else if (tag === 9 && key === "blocks") list("block");
        else skip(tag);
        continue;
      }
      if (mode === "palette") {
        // Current data uses `id`; older snapshots use `Name`.
        if (tag === 8 && (key === "id" || key === "Name")) onBlock(text());
        else skip(tag);
        continue;
      }
      if (mode === "block") {
        if (tag === 10 && key === "nbt") compound("nbt");
        else skip(tag);
        continue;
      }
      if (tag === 8 && key === "final_state") onBlock(text().split("[")[0] as string);
      else skip(tag);
    }
  };

  if (u1() !== 10) throw new Error("structure NBT is not a compound");
  text(); // root name
  compound("root");
}

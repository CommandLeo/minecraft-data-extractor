import AdmZip from "adm-zip";
import StreamZip from "node-stream-zip";

interface JarEntry {
  entryName: string;
  getData(): Buffer;
}

/** The slice of the zip API the pipeline uses, so the backing library can change. */
export interface Jar {
  getEntry(name: string): JarEntry | null;
  getEntries(): JarEntry[];
  close?(): void;
}

class StreamEntry implements JarEntry {
  readonly entryName: string;
  private readonly zip: StreamZip;

  constructor(zip: StreamZip, entryName: string) {
    this.zip = zip;
    this.entryName = entryName;
  }

  getData(): Buffer {
    return this.zip.entryDataSync(this.entryName);
  }
}

/** Reads one central directory into memory and inflates entries on demand. */
export async function openJarFile(file: string): Promise<Jar> {
  const zip = new StreamZip({ file, storeEntries: true });
  try {
    await new Promise<void>((resolve, reject) => {
      zip.on("ready", () => resolve());
      zip.on("error", reject);
    });
  } catch {
    // Unusual archive: fall back to the fully in-memory reader.
    return new AdmZip(file);
  }

  const names = Object.keys(zip.entries());
  let entries: JarEntry[] | undefined;
  return {
    getEntry: name => (zip.entry(name) ? new StreamEntry(zip, name) : null),
    getEntries: () => (entries ??= names.map(name => new StreamEntry(zip, name))),
    close: () => zip.close(),
  };
}

/** For jars that only exist in memory (`--no-cache`). */
export function openJarBuffer(buffer: Buffer): Jar {
  return new AdmZip(buffer);
}

import { readJavaClassHeader } from "#core/classfile";
import { parseJavaSource } from "#core/java";
import type { Jar } from "#core/zip";

import type { ClassSources } from "./state.ts";

const BLOCKS_CLASS = "net/minecraft/world/level/block/Blocks";

interface ImportMap {
  packageName: string;
  explicit: Map<string, string>;
  wildcards: string[];
}

const sourcesCache = new WeakMap<object, ClassSources>();

/** Resolves simple class names using each source's package and imports. */
export function createSources(ctx: { source(key: string): string | undefined; zip: Jar }): ClassSources {
  const cached = sourcesCache.get(ctx);
  if (cached) return cached;

  const canonicalNames = new Map<string, string>();
  for (const entry of ctx.zip.getEntries()) {
    if (!entry.entryName.endsWith(".class")) continue;
    const internal = entry.entryName.slice(0, -".class".length);
    canonicalNames.set(internal.replaceAll("/", ".").replaceAll("$", "."), internal);
  }

  const importCache = new Map<string, ImportMap | null>();
  const importsFor = (internalName: string): ImportMap | null => {
    if (importCache.has(internalName)) return importCache.get(internalName) ?? null;
    const source = ctx.source(internalName);
    if (!source) {
      // Block classes live in the default package even when Blocks.java is not decompiled
      // under its internal name (for example in a focused run that only needs the registry).
      if (internalName === BLOCKS_CLASS) {
        const value: ImportMap = {
          packageName: "net.minecraft.world.level.block",
          explicit: new Map(),
          wildcards: [],
        };
        importCache.set(internalName, value);
        return value;
      }
      importCache.set(internalName, null);
      return null;
    }
    const tree = parseJavaSource(source);
    const packageName =
      tree.rootNode.namedChildren
        .find(node => node.type === "package_declaration")
        ?.namedChildren.find(node => node.type === "scoped_identifier")?.text ?? "";
    const explicit = new Map<string, string>();
    const wildcards: string[] = [];
    for (const node of tree.rootNode.namedChildren) {
      if (node.type !== "import_declaration") continue;
      if (node.children.some(child => child.type === "static")) continue;
      const path = node.namedChildren.find(
        child => child.type === "scoped_identifier" || child.type === "identifier",
      )?.text;
      if (!path) continue;
      if (node.namedChildren.some(child => child.type === "asterisk")) wildcards.push(path);
      else explicit.set(path.split(".").pop()!, path);
    }
    const value = { packageName, explicit, wildcards };
    importCache.set(internalName, value);
    return value;
  };

  const resolve = (simpleName: string, from = BLOCKS_CLASS): string | undefined => {
    if (simpleName.includes("/")) {
      return ctx.zip.getEntry(`${simpleName}.class`) ? simpleName : undefined;
    }
    const direct = canonicalNames.get(simpleName);
    if (direct) return direct;
    const imports = importsFor(from);
    if (!imports) return undefined;
    const explicit = imports.explicit.get(simpleName);
    if (explicit) return canonicalNames.get(explicit);
    for (const wildcard of imports.wildcards) {
      const found = canonicalNames.get(`${wildcard}.${simpleName}`);
      if (found) return found;
    }
    if (imports.packageName) {
      return canonicalNames.get(`${imports.packageName}.${simpleName}`);
    }
    return undefined;
  };

  const sources: ClassSources = {
    source: internalName => ctx.source(internalName),
    internalName: (simpleName, from) => resolve(simpleName, from),
    header: internalName => readJavaClassHeader(ctx.zip, internalName),
  };
  sourcesCache.set(ctx, sources);
  return sources;
}

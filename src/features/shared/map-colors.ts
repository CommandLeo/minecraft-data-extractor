import { getFieldDeclarators, getMethodArguments, getNumberLiteral, parseJavaSource, stringValue } from "#core/java";
import { formatCount, printDetail } from "#core/log";
import { UnsupportedFeature, type FeatureModule } from "#core/pipeline/module";
import type { ExtractOptions } from "#types/extract";

import { type ExtractDomain, runExtract, writeExtractOutput } from "../../extract-core.ts";

export function parseMapColorPalette(mapColorSource: string): Record<string, string> {
  const palette: Record<string, string> = {};

  const mapColorTree = parseJavaSource(mapColorSource);
  for (const field of mapColorTree.rootNode.descendantsOfType("field_declaration")) {
    const declarator = field.namedChildren.find(child => child.type === "variable_declarator");
    const name = declarator?.childForFieldName("name")?.text.toLowerCase();
    if (!name) continue;
    const args = declarator
      ?.childForFieldName("value")
      ?.descendantsOfType("object_creation_expression")[0]
      ?.childForFieldName("arguments")?.namedChildren;
    const id = getNumberLiteral(args?.[0]);
    const color = getNumberLiteral(args?.[1]);
    if (id === null || color === null) continue;
    palette[name] =
      name === "none" || id === 0 || color === 0 ? "transparent" : `#${color.toString(16).padStart(6, "0")}`;
  }

  return palette;
}

export interface DyeMapColors {
  default: Record<string, string>;
  terracotta: Record<string, string>;
}

/**
 * Maps dye color names to the MapColor constants they select. 26.3 stores them
 * in DyeColor's constants; later versions moved them to MapColor collections.
 */
export function parseDyeMapColors(
  mapColorSource: string | undefined,
  dyeColorSource: string | undefined,
): DyeMapColors {
  const maps: DyeMapColors = { default: {}, terracotta: {} };
  if (!dyeColorSource) return maps;

  const dyes: string[] = [];
  const dyeTree = parseJavaSource(dyeColorSource);
  for (const constant of dyeTree.rootNode.descendantsOfType("enum_constant")) {
    const args = constant.childForFieldName("arguments")?.namedChildren ?? [];
    const name = stringValue(args[1]) ?? constant.childForFieldName("name")?.text.toLowerCase();
    if (!name) continue;
    dyes.push(name);

    const colors = args
      .filter(arg => arg.type === "field_access" && arg.childForFieldName("object")?.text === "MapColor")
      .map(arg => arg.childForFieldName("field")?.text.toLowerCase())
      .filter((color): color is string => Boolean(color));
    if (colors[0]) maps.default[name] = colors[0];
    if (colors[1]) maps.terracotta[name] = colors[1];
  }

  if (Object.keys(maps.default).length > 0 || !mapColorSource) return maps;

  const fields = new Map(getFieldDeclarators(parseJavaSource(mapColorSource)).map(entry => [entry.name, entry.value]));
  const collections = [
    ["DYE_TO_DEFAULT_COLOR", maps.default],
    ["DYE_TO_TERRACOTTA_COLOR", maps.terracotta],
  ] as const;
  for (const [fieldName, target] of collections) {
    const initializer = fields.get(fieldName);
    if (!initializer) continue;
    const colors = getMethodArguments(initializer).map(arg =>
      (arg.type === "field_access" ? arg.childForFieldName("field")?.text : arg.text)?.toLowerCase(),
    );
    dyes.forEach((dye, index) => {
      const color = colors[index];
      if (color) target[dye] = color;
    });
  }

  return maps;
}

const mapColorPaletteModule: FeatureModule<any> = {
  id: "shared.map-colors",
  group: "shared",
  properties: [],
  implicit: true,
  classes: [{ key: "mapColor", names: ["net/minecraft/world/level/material/MapColor"] }],
  create(ctx) {
    const mapColorSource = ctx.source("mapColor");
    if (!mapColorSource) throw new UnsupportedFeature("MapColor is unavailable");
    const palette = parseMapColorPalette(mapColorSource);
    if (Object.keys(palette).length === 0) throw new UnsupportedFeature("MapColor has no color fields");
    return { data: palette };
  },
};

export const mapColorDomain: ExtractDomain<"mapColors"> = {
  target: "mapColors",
  title: "Minecraft Map Colors",
  label: "colors",
  modules: [mapColorPaletteModule],
  requiredModule: "shared.map-colors",
  baseFields: [],
  extract({ moduleData }) {
    const palette = (moduleData.get("shared.map-colors") ?? {}) as Record<string, string>;
    printDetail(`extracting ${formatCount(Object.keys(palette).length)} map colors`, 2);
    return palette;
  },
};

/** Extracts only the map color palette, without running the block pipeline. */
export async function extractMapColors(options: ExtractOptions = {}): Promise<Record<string, string>> {
  const result = await runExtract([mapColorDomain], ["mapColors"], options);
  if (!options.listFeatures) writeExtractOutput(options, result.data.mapColors, result.version);
  return result.data.mapColors;
}

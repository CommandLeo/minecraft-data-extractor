import type Parser from "tree-sitter";

import { getVariableDeclarator, parseJavaSource, stringValue, typeBaseName } from "#core/java";
import { UnsupportedFeature, type FeatureModule } from "#core/pipeline/module";
import type { WeatheringVariantData } from "#core/variants";

export interface WeatheringPrefixData {
  variants: WeatheringVariantData[];
  /** Collection names that differ by state, keyed by the unaffected id. */
  specialNames: Map<string, Map<string, string>>;
}

export const weatheringPrefixModule: FeatureModule<any> = {
  id: "shared.weathering-prefixes",
  group: "shared",
  properties: [],
  classes: [
    { key: "weatheringCopperCollection", names: ["net/minecraft/world/level/block/WeatheringCopperCollection"] },
    { key: "blockItemIds", names: ["net/minecraft/references/BlockItemIds"] },
  ],
  create(ctx) {
    return { data: parseWeatheringPrefixes(ctx.source("weatheringCopperCollection"), ctx.source("blockItemIds")) };
  },
};

export function parseWeatheringPrefixes(
  collectionSource: string | undefined,
  blockItemIdsSource: string | undefined,
): WeatheringPrefixData {
  const states = parseStates(collectionSource);
  if (states.length === 0) throw new UnsupportedFeature("WeatheringCopperCollection has no STATES entry");
  const variants = parseVariants(collectionSource, states);
  if (variants.length === 0) throw new UnsupportedFeature("WeatheringCopperCollection has no PREFIXES entry");
  return { variants, specialNames: parseSpecialNames(blockItemIdsSource, states) };
}

function parseStates(source: string | undefined): string[] {
  if (!source) return [];
  const value = fieldValue(parseJavaSource(source), "STATES");
  if (!value) return [];
  return argumentNodes(value)
    .map(node => node.childForFieldName("field")?.text)
    .filter((name): name is string => Boolean(name));
}

function parseVariants(source: string | undefined, states: string[]): WeatheringVariantData[] {
  if (!source) return [];
  const value = fieldValue(parseJavaSource(source), "PREFIXES");
  if (!value) return [];
  const groups = argumentNodes(value).map(group => stringLiterals(group));
  const variants: WeatheringVariantData[] = [];
  for (const group of groups.length > 0 ? groups : [stringLiterals(value)]) {
    for (const [index, prefix] of group.entries()) {
      variants.push({ prefix, state: states[index % states.length] ?? "" });
    }
  }
  return variants;
}

function parseSpecialNames(source: string | undefined, states: string[]): Map<string, Map<string, string>> {
  const special = new Map<string, Map<string, string>>();
  if (!source || states.length === 0) return special;
  const tree = parseJavaSource(source);
  for (const declaration of [
    ...tree.rootNode.descendantsOfType("field_declaration"),
    ...tree.rootNode.descendantsOfType("constant_declaration"),
  ]) {
    const type = declaration.childForFieldName("type");
    if (!type || typeBaseName(type) !== "ByState") continue;
    const declarator = getVariableDeclarator(declaration);
    if (!declarator) continue;
    const names = stringLiterals(declarator.value);
    if (names.length !== states.length) continue;
    const byState = new Map<string, string>();
    states.forEach((state, index) => byState.set(state, names[index]!));
    special.set(names[0]!, byState);
  }
  return special;
}

function fieldValue(tree: Parser.Tree, name: string): Parser.SyntaxNode | null {
  for (const declaration of [
    ...tree.rootNode.descendantsOfType("field_declaration"),
    ...tree.rootNode.descendantsOfType("constant_declaration"),
  ]) {
    const declarator = getVariableDeclarator(declaration);
    if (declarator?.name === name) return declarator.value;
  }
  return null;
}

function argumentNodes(value: Parser.SyntaxNode): Parser.SyntaxNode[] {
  return value.childForFieldName("arguments")?.namedChildren ?? [];
}

function stringLiterals(node: Parser.SyntaxNode): string[] {
  return node.descendantsOfType("string_literal").map(literal => stringValue(literal) ?? "");
}

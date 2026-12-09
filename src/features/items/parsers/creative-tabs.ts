import type Parser from "tree-sitter";

import { getMethodArguments, parseJavaSource, stringValue, typeBaseName } from "#core/java";
import { colorVariants, weatheringVariants } from "#core/variants";
import type { WeatheringPrefixData } from "#features/shared/weathering-prefixes";

interface ItemFieldMeta {
  typeText: string;
  id: string;
}

export function buildItemsFieldMap(itemsSource: string, ids: Map<string, string>): Map<string, ItemFieldMeta> {
  const fieldMap = new Map<string, ItemFieldMeta>();
  const tree = parseJavaSource(itemsSource);
  const body = tree.rootNode.descendantsOfType("class_declaration")[0]?.childForFieldName("body");
  if (!body) return fieldMap;

  for (const field of body.namedChildren.filter(c => c.type === "field_declaration")) {
    const type = field.childForFieldName("type");
    const name = field.namedChildren.find(c => c.type === "variable_declarator")?.childForFieldName("name")?.text;
    if (!name || !type) continue;
    const id = ids.get(name);
    if (!id) throw new Error(`Items.${name} has no item id`);
    fieldMap.set(name, { typeText: typeBaseName(type), id });
  }
  return fieldMap;
}

export function parseCreativeTabs(
  source: string,
  fieldMap: Map<string, ItemFieldMeta>,
  lang: Record<string, string>,
  dyeColors: string[],
  weathering: WeatheringPrefixData,
): Map<string, string[]> {
  const tree = parseJavaSource(source);
  const itemTabs = new Map<string, Set<string>>();

  const add = (pureId: string, tab: string) => {
    const fullId = pureId.startsWith("minecraft:") ? pureId : `minecraft:${pureId}`;
    let tabs = itemTabs.get(fullId);
    if (!tabs) {
      tabs = new Set();
      itemTabs.set(fullId, tabs);
    }
    tabs.add(tab);
  };

  const copperFamilies: string[] = [];
  for (const method of tree.rootNode.descendantsOfType("method_declaration")) {
    if (method.childForFieldName("name")?.text !== "copperBlockFamilies") continue;
    for (const invocation of method.descendantsOfType("method_invocation")) {
      if (invocation.childForFieldName("name")?.text !== "accept") continue;
      const arg = invocation.childForFieldName("arguments")?.namedChildren[0];
      if (arg?.type !== "field_access" || arg.childForFieldName("object")?.text !== "Items") continue;
      const meta = fieldMap.get(arg.childForFieldName("field")?.text ?? "");
      if (meta) copperFamilies.push(meta.id);
    }
  }

  for (const call of tree.rootNode.descendantsOfType("method_invocation")) {
    if (call.childForFieldName("name")?.text !== "register" || call.childForFieldName("object")?.text !== "Registry") {
      continue;
    }
    const tabKey = call.childForFieldName("arguments")?.namedChildren[1]?.text;
    if (tabKey === "SEARCH" || tabKey === "HOTBAR" || tabKey === "INVENTORY") continue;

    let titleKey = "";
    let displayLambda: Parser.SyntaxNode | null = null;
    for (const sub of call.descendantsOfType("method_invocation")) {
      if (sub.childForFieldName("name")?.text === "title") {
        for (const literal of sub.childForFieldName("arguments")?.descendantsOfType("string_literal") ?? []) {
          titleKey = stringValue(literal) ?? titleKey;
        }
      }
      if (sub.childForFieldName("name")?.text === "displayItems") {
        displayLambda =
          sub.childForFieldName("arguments")?.namedChildren.find(arg => arg.type === "lambda_expression") ?? null;
      }
    }

    const title = (titleKey && lang[titleKey]) || titleKey;
    if (!displayLambda || !title) continue;

    for (const invocation of displayLambda.descendantsOfType("method_invocation")) {
      const name = invocation.childForFieldName("name")?.text;
      const object = invocation.childForFieldName("object");

      if (name === "copperBlockFamilies") {
        for (const family of copperFamilies) {
          for (const variant of weatheringVariants(family, weathering.variants, weathering.specialNames))
            add(variant.id, title);
        }
        continue;
      }

      if (name === "registerColoredItems") {
        const args = getMethodArguments(invocation);
        const last = args[args.length - 1];
        if (last?.type === "field_access" && last.childForFieldName("object")?.text === "Items") {
          const meta = fieldMap.get(last.childForFieldName("field")?.text ?? "");
          if (meta) for (const variant of colorVariants(meta.id, dyeColors)) add(variant.id, title);
        }
        continue;
      }

      if (
        name === "forEach" &&
        object?.type === "field_access" &&
        object.childForFieldName("object")?.text === "Items"
      ) {
        const meta = fieldMap.get(object.childForFieldName("field")?.text ?? "");
        if (meta?.typeText.includes("ColorCollection")) {
          for (const variant of colorVariants(meta.id, dyeColors)) add(variant.id, title);
        } else if (meta?.typeText.includes("WeatheringCopperCollection")) {
          for (const variant of weatheringVariants(meta.id, weathering.variants, weathering.specialNames))
            add(variant.id, title);
        }
        continue;
      }

      const generators: Record<string, string> = {
        generateSuspiciousStews: "suspicious_stew",
        generateOminousBottles: "ominous_bottle",
        generateFireworksAllDurations: "firework_rocket",
        generatePresetPaintings: "painting",
        generateEnchantmentBookTypesOnlyMaxLevel: "enchanted_book",
        generateEnchantmentBookTypesAllLevels: "enchanted_book",
        getOminousBannerInstance: "white_banner",
      };
      if (name && generators[name]) {
        add(generators[name], title);
        continue;
      }

      if (name === "generateInstrumentTypes" || name === "generatePotionEffectTypes") {
        for (const arg of getMethodArguments(invocation)) {
          if (arg.type !== "field_access" || arg.childForFieldName("object")?.text !== "Items") continue;
          const meta = fieldMap.get(arg.childForFieldName("field")?.text ?? "");
          if (meta) add(meta.id, title);
        }
        continue;
      }

      if (name !== "accept") continue;
      const argsNode = invocation.childForFieldName("arguments");
      if (!argsNode) continue;

      for (const sub of argsNode.descendantsOfType("method_invocation")) {
        const subName = sub.childForFieldName("name")?.text;
        if (subName === "white") {
          const target = sub.childForFieldName("object");
          if (target?.type === "field_access" && target.childForFieldName("object")?.text === "Items") {
            const meta = fieldMap.get(target.childForFieldName("field")?.text ?? "");
            if (meta) add(`white_${meta.id}`, title);
          }
        } else if (subName === "unaffected") {
          let current: Parser.SyntaxNode | null = sub.childForFieldName("object");
          let waxed = false;
          let rootField = "";
          while (current) {
            if (current.type === "method_invocation" && current.childForFieldName("name")?.text === "waxed")
              waxed = true;
            else if (current.type === "field_access" && current.childForFieldName("object")?.text === "Items") {
              rootField = current.childForFieldName("field")?.text ?? "";
            }
            current = current.childForFieldName("object");
          }
          const meta = fieldMap.get(rootField);
          if (meta) add(waxed ? `waxed_${meta.id}` : meta.id, title);
        }
      }

      for (const access of argsNode.descendantsOfType("field_access")) {
        if (access.childForFieldName("object")?.text !== "Items") continue;
        const parent = access.parent;
        if (parent?.type === "method_invocation" && parent.childForFieldName("object") === access) continue;
        const meta = fieldMap.get(access.childForFieldName("field")?.text ?? "");
        if (meta?.typeText === "Item") add(meta.id, title);
      }
    }
  }

  const result = new Map<string, string[]>();
  for (const [id, tabs] of itemTabs) result.set(id, Array.from(tabs));
  return result;
}

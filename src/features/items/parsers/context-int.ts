import type Parser from "tree-sitter";

import {
  evaluateIntExpression,
  findMethodBody,
  getFieldAccess,
  getMethodArguments,
  getNumberLiteral,
  parseJavaSource,
} from "#core/java";
import { ITEM_TAG_DIRECTORIES, loadRawTags, normalizeId, resolveTag } from "#core/tags";
import type { Jar } from "#core/zip";

export interface ContextIntData {
  composterChances: Map<string, number>;
  cookingFuelBurnTimes: Map<string, number>;
  legacyComposterChances: Map<string, number>;
  legacyCookingFuelBurnTimes: Map<string, number>;
}

interface ContextIntSources {
  contextIntProviders?: string;
  composterBlock?: string;
  fuelValues?: string;
  itemFields: Map<string, string>;
  blockFields: Map<string, string>;
  itemTags: Map<string, string>;
  zip: Jar;
}

export function parseContextIntData(sources: ContextIntSources): ContextIntData {
  const modern = parseContextIntProviders(sources.contextIntProviders);
  const legacy = Boolean(sources.composterBlock || sources.fuelValues);
  const itemIds = legacy ? sources.itemFields : new Map<string, string>();

  return {
    ...modern,
    legacyComposterChances: parseLegacyComposter(sources.composterBlock, itemIds),
    legacyCookingFuelBurnTimes: parseLegacyCookingFuel(
      sources.fuelValues,
      itemIds,
      sources.blockFields,
      sources.itemTags,
      sources.zip,
    ),
  };
}

function parseContextIntProviders(source: string | undefined): {
  composterChances: Map<string, number>;
  cookingFuelBurnTimes: Map<string, number>;
} {
  const composterChances = new Map<string, number>();
  const cookingFuelBurnTimes = new Map<string, number>();
  if (!source) return { composterChances, cookingFuelBurnTimes };

  const tree = parseJavaSource(source);
  for (const invocation of tree.rootNode.descendantsOfType("method_invocation")) {
    if (invocation.childForFieldName("name")?.text !== "register") continue;
    const args = getMethodArguments(invocation);
    if (args.length < 2) continue;
    const key = args[0]?.text;
    const value = args[1];
    if (!key || value?.type !== "method_invocation") continue;

    const provider = value.childForFieldName("name")?.text;
    const providerArgs = getMethodArguments(value);
    if (provider === "compostable" && providerArgs.length > 0) {
      const chance = getNumberLiteral(providerArgs[providerArgs.length - 1]);
      if (chance !== null) composterChances.set(key, chance / 100);
    } else if (provider === "cooking" && providerArgs.length > 0) {
      const burnTime = getNumberLiteral(providerArgs[providerArgs.length - 1]);
      if (burnTime !== null) cookingFuelBurnTimes.set(key, burnTime);
    }
  }

  return { composterChances, cookingFuelBurnTimes };
}

function parseLegacyComposter(source: string | undefined, itemIds: Map<string, string>): Map<string, number> {
  const chances = new Map<string, number>();
  if (!source) return chances;

  const body = findMethodBody(parseJavaSource(source), ["bootStrap", "bootstrap"]);
  if (!body) return chances;

  for (const invocation of body.descendantsOfType("method_invocation")) {
    if (invocation.childForFieldName("name")?.text !== "add") continue;
    const args = getMethodArguments(invocation);
    if (args.length < 2) continue;
    const chance = getNumberLiteral(args[0]);
    const access = getFieldAccess(args[1]);
    if (chance === null || !access) continue;
    if (access.object !== "Items") throw new Error(`Unsupported composter item holder ${access.object}`);
    const id = itemIds.get(access.field);
    if (!id) throw new Error(`Missing item id for Items.${access.field}`);
    chances.set(`minecraft:${id}`, chance);
  }
  return chances;
}

function parseLegacyCookingFuel(
  source: string | undefined,
  itemIds: Map<string, string>,
  blockFields: Map<string, string>,
  itemTags: Map<string, string>,
  zip: Jar,
): Map<string, number> {
  const burnTimes = new Map<string, number>();
  if (!source) return burnTimes;

  const tree = parseJavaSource(source);
  const methods = tree.rootNode
    .descendantsOfType("method_declaration")
    .filter(node => node.childForFieldName("name")?.text === "vanillaBurnTimes");
  const baseUnit = findBaseUnit(methods) ?? 200;
  const method = methods.find(node => formalParameterCount(node) >= 3);
  const body = method?.childForFieldName("body");
  if (!body) return burnTimes;

  const rawTags = loadRawTags(zip, ITEM_TAG_DIRECTORIES);
  const variables = new Map([["baseUnit", baseUnit]]);
  const calls = body
    .descendantsOfType("method_invocation")
    .filter(call => ["add", "remove"].includes(call.childForFieldName("name")?.text ?? ""))
    .toSorted(
      (a, b) => (a.childForFieldName("name")?.startIndex ?? 0) - (b.childForFieldName("name")?.startIndex ?? 0),
    );

  for (const call of calls) {
    const name = call.childForFieldName("name")?.text;
    const args = getMethodArguments(call);
    const access = getFieldAccess(args[0]);
    if (!access) continue;

    if (name === "remove" && access.object === "ItemTags") {
      const tag = itemTags.get(access.field);
      if (!tag) throw new Error(`Missing ItemTags.${access.field}`);
      for (const id of resolveTag(rawTags, `minecraft:${tag}`)) burnTimes.delete(normalizeId(id));
      continue;
    }
    if (name !== "add" || args.length < 2) continue;

    const value = evaluateIntExpression(args[1], variables);
    if (value === null) continue;
    if (access.object === "ItemTags") {
      const tag = itemTags.get(access.field);
      if (!tag) throw new Error(`Missing ItemTags.${access.field}`);
      for (const id of resolveTag(rawTags, `minecraft:${tag}`)) burnTimes.set(normalizeId(id), value);
    } else if (access.object === "Items") {
      const id = itemIds.get(access.field);
      if (!id) throw new Error(`Missing item id for Items.${access.field}`);
      burnTimes.set(`minecraft:${id}`, value);
    } else if (access.object === "Blocks") {
      const id = blockFields.get(access.field);
      if (!id) throw new Error(`Missing item id for Blocks.${access.field}`);
      burnTimes.set(`minecraft:${id}`, value);
    } else {
      throw new Error(`Unsupported fuel item holder ${access.object}`);
    }
  }

  return burnTimes;
}

function findBaseUnit(methods: Parser.SyntaxNode[]): number | null {
  for (const method of methods) {
    if (formalParameterCount(method) !== 2) continue;
    const body = method.childForFieldName("body");
    if (!body) continue;
    for (const call of body.descendantsOfType("method_invocation")) {
      if (call.childForFieldName("name")?.text !== "vanillaBurnTimes") continue;
      const args = getMethodArguments(call);
      const value = getNumberLiteral(args[args.length - 1]);
      if (value !== null) return value;
    }
  }
  return null;
}

function formalParameterCount(node: Parser.SyntaxNode): number {
  const params =
    node.childForFieldName("parameters") ?? node.namedChildren.find(child => child.type === "formal_parameters");
  return params?.namedChildren.length ?? 0;
}

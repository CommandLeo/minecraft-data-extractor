import type Parser from "tree-sitter";

import {
  findFieldAccess,
  getFieldDeclarators,
  getNumberLiteral,
  parseJavaSource,
  stringValue,
  typeBaseName,
} from "#core/java";
import type { ParsedEffect } from "#features/effects/parsers/effects";
import type { ParsedPotion } from "#features/potions/types";
import { formatColor } from "#features/shared/color";
import { parseRegisterEntries } from "#features/shared/id-constants";
import type { PotionEffectData } from "#types/potion";

const FALLBACK_BASE_POTION_COLOR = "#385dc6";

export interface ParsePotionsOptions {
  potionIds: Map<string, string>;
  effectsByField: Map<string, ParsedEffect>;
  baseColor?: string;
}

/** Reads `PotionContents.BASE_POTION_COLOR` as `#rrggbb`, with the known value as fallback. */
export function parseBasePotionColor(source: string | undefined): string {
  if (!source) return FALLBACK_BASE_POTION_COLOR;
  for (const { name, value } of getFieldDeclarators(parseJavaSource(source))) {
    if (name !== "BASE_POTION_COLOR") continue;
    const color = getNumberLiteral(value);
    if (color !== null) return formatColor(color);
  }
  return FALLBACK_BASE_POTION_COLOR;
}

export function parsePotions(source: string, options: ParsePotionsOptions): ParsedPotion[] {
  const potions: ParsedPotion[] = [];

  for (const { args } of parseRegisterEntries(source)) {
    const id = potionId(args[0], options.potionIds);
    const creation = objectCreation(args[1], "Potion");
    if (!id || !creation) continue;

    const constructorArgs = creation.childForFieldName("arguments")?.namedChildren ?? [];
    const suffix = stringValue(constructorArgs[0]);
    if (!suffix) continue;

    const effects: PotionEffectData[] = [];
    let red = 0;
    let green = 0;
    let blue = 0;
    let weight = 0;

    for (const effectCreation of effectInstances(constructorArgs.slice(1))) {
      const effectArgs = effectCreation.childForFieldName("arguments")?.namedChildren ?? [];
      const access = findFieldAccess(effectArgs[0], "MobEffects");
      const effect = access?.field ? options.effectsByField.get(access.field) : undefined;
      if (!effect) {
        if (access?.field) throw new Error(`Missing MobEffects.${access.field}`);
        continue;
      }
      const duration = getNumberLiteral(effectArgs[1]);
      if (duration === null) continue;
      const amplifier = getNumberLiteral(effectArgs[2]) ?? 0;
      effects.push({ effect: `minecraft:${effect.id}`, duration, amplifier });

      const rgb = Number.parseInt(effect.color.slice(1), 16);
      const effectWeight = amplifier + 1;
      red += effectWeight * ((rgb >> 16) & 0xff);
      green += effectWeight * ((rgb >> 8) & 0xff);
      blue += effectWeight * (rgb & 0xff);
      weight += effectWeight;
    }

    const baseColor = options.baseColor ?? FALLBACK_BASE_POTION_COLOR;
    const color =
      weight === 0
        ? baseColor
        : formatColor((Math.trunc(red / weight) << 16) | (Math.trunc(green / weight) << 8) | Math.trunc(blue / weight));
    potions.push({ id, suffix, color, effects });
  }

  return potions;
}

function potionId(node: Parser.SyntaxNode | undefined, ids: Map<string, string>): string | null {
  if (!node) return null;
  if (node.type === "string_literal") return stringValue(node);
  const access = findFieldAccess(node, "PotionIds");
  if (!access?.field) return null;
  const id = ids.get(access.field);
  if (!id) throw new Error(`Missing PotionIds.${access.field}`);
  return id;
}

function objectCreation(node: Parser.SyntaxNode | undefined, typeName: string): Parser.SyntaxNode | null {
  if (!node) return null;
  const creation =
    node.type === "object_creation_expression" ? node : node.descendantsOfType("object_creation_expression")[0];
  if (!creation) return null;
  const type = creation.childForFieldName("type");
  return type && typeBaseName(type) === typeName ? creation : null;
}

function effectInstances(args: Parser.SyntaxNode[]): Parser.SyntaxNode[] {
  const result: Parser.SyntaxNode[] = [];
  for (const arg of args) {
    const candidates =
      arg.type === "object_creation_expression" ? [arg] : arg.descendantsOfType("object_creation_expression");
    for (const creation of candidates) {
      const type = creation.childForFieldName("type");
      if (type && typeBaseName(type) === "MobEffectInstance") result.push(creation);
    }
  }
  return result;
}

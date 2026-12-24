import type Parser from "tree-sitter";

import { getFieldAccess, getMethodArguments, getNumberLiteral, stringValue, typeBaseName } from "#core/java";
import type { ConstantResolver } from "#features/blocks/parsers/constants";
import { formatColor } from "#features/shared/color";
import { parseRegisterEntries } from "#features/shared/id-constants";
import type { AttributeModifierData } from "#types/effect";

export interface ParsedEffect {
  id: string;
  fieldName: string;
  implClass: string;
  color: string;
  category: string;
  instantaneous: boolean;
  blendIn: number | null;
  blendOut: number | null;
  blendOutAdvance: number | null;
}

export interface ParseEffectsOptions {
  effectIds: Map<string, string>;
  categories: ConstantResolver;
  isInstantaneous: (implClass: string) => boolean;
}

export interface ParseAttributeModifiersOptions {
  fieldIds: Map<string, string>;
  attributes: Map<string, string>;
  resolveOperation: (field: string) => string | null;
}

export function parseEffects(source: string, options: ParseEffectsOptions): ParsedEffect[] {
  const effects: ParsedEffect[] = [];

  for (const { fieldName, args, builder } of parseRegisterEntries(source)) {
    const id = effectId(args[0], options.effectIds);
    if (!id) continue;

    const creation = builder.descendantsOfType("object_creation_expression")[0];
    const type = creation?.childForFieldName("type");
    const implClass = type ? typeBaseName(type) : null;
    if (!creation || !implClass) continue;

    const constructorArgs = creation.childForFieldName("arguments")?.namedChildren ?? [];
    const categoryAccess = objectFieldAccess(constructorArgs[0], "MobEffectCategory");
    const color = getNumberLiteral(constructorArgs[1]);
    if (!categoryAccess?.field || color === null) continue;
    const category =
      options.categories.resolveField("MobEffectCategory", categoryAccess.field) ?? categoryAccess.field.toLowerCase();

    let blendIn: number | null = null;
    let blendOut: number | null = null;
    let blendOutAdvance: number | null = null;

    for (const call of builder.descendantsOfType("method_invocation")) {
      if (call.childForFieldName("name")?.text !== "setBlendDuration") continue;
      const values = getMethodArguments(call).map(arg => getNumberLiteral(arg));
      const first = values[0];
      if (values.length === 1 && first !== undefined && first !== null) {
        blendIn = blendOut = blendOutAdvance = first;
      } else if (values.length >= 3) {
        const second = values[1];
        const third = values[2];
        if (
          first !== undefined &&
          first !== null &&
          second !== undefined &&
          second !== null &&
          third !== undefined &&
          third !== null
        ) {
          blendIn = first;
          blendOut = second;
          blendOutAdvance = third;
        }
      }
    }

    effects.push({
      id,
      fieldName,
      implClass,
      color: formatColor(color),
      category,
      instantaneous: options.isInstantaneous(implClass),
      blendIn,
      blendOut,
      blendOutAdvance,
    });
  }

  return effects;
}

/** Parses `withSoundOnAdded(SoundEvents.X)` per effect registration. */
export function parseEffectSounds(
  source: string,
  fieldIds: Map<string, string>,
  sounds: Map<string, string>,
): Map<string, string> {
  const result = new Map<string, string>();

  for (const { fieldName, builder } of parseRegisterEntries(source)) {
    const id = fieldIds.get(fieldName);
    if (!id) continue;

    for (const call of builder.descendantsOfType("method_invocation")) {
      if (call.childForFieldName("name")?.text !== "withSoundOnAdded") continue;
      const access = objectFieldAccess(getMethodArguments(call)[0], "SoundEvents");
      const sound = access?.field ? sounds.get(access.field) : undefined;
      if (sound) result.set(id, sound);
    }
  }

  return result;
}

export function parseAttributeModifiers(
  source: string,
  options: ParseAttributeModifiersOptions,
): Map<string, AttributeModifierData[]> {
  const modifiers = new Map<string, AttributeModifierData[]>();

  for (const { fieldName, builder } of parseRegisterEntries(source)) {
    const id = options.fieldIds.get(fieldName);
    if (!id) continue;

    const entries: AttributeModifierData[] = [];
    for (const call of builder.descendantsOfType("method_invocation")) {
      if (call.childForFieldName("name")?.text !== "addAttributeModifier") continue;
      const args = getMethodArguments(call);
      const attributeAccess = objectFieldAccess(args[0], "Attributes");
      if (!attributeAccess?.field) continue;
      const attribute = options.attributes.get(attributeAccess.field);
      if (!attribute) throw new Error(`Missing Attributes.${attributeAccess.field}`);

      const modifier = firstStringLiteral(args[1]);
      const amount = getNumberLiteral(args[2]);
      const operationAccess = objectFieldAccess(args[3], "Operation");
      const operationField = operationAccess?.field;
      const operation = operationField
        ? (options.resolveOperation(operationField) ?? operationField.toLowerCase())
        : null;
      if (!modifier || amount === null || !operation) continue;

      entries.push({
        attribute: `minecraft:${attribute}`,
        modifier: `minecraft:${modifier}`,
        amount,
        operation,
      });
    }
    if (entries.length > 0) modifiers.set(id, entries);
  }

  return modifiers;
}

function effectId(node: Parser.SyntaxNode | undefined, ids: Map<string, string>): string | null {
  if (!node) return null;
  if (node.type === "string_literal") return stringValue(node);
  const access = objectFieldAccess(node, "MobEffectIds");
  if (!access?.field) return null;
  const id = ids.get(access.field);
  if (!id) throw new Error(`Missing MobEffectIds.${access.field}`);
  return id;
}

function objectFieldAccess(
  node: Parser.SyntaxNode | null | undefined,
  objectName: string,
): { object: string; field: string } | null {
  if (!node) return null;
  const direct = getFieldAccess(node);
  if (matchesObject(direct?.object, objectName)) return direct;
  for (const access of node.descendantsOfType("field_access")) {
    const found = getFieldAccess(access);
    if (matchesObject(found?.object, objectName)) return found;
  }
  return null;
}

function matchesObject(object: string | undefined, name: string): boolean {
  return object === name || object?.endsWith(`.${name}`) === true;
}

function firstStringLiteral(node: Parser.SyntaxNode | null | undefined): string | null {
  if (!node) return null;
  const literal = node.type === "string_literal" ? node : node.descendantsOfType("string_literal")[0];
  return stringValue(literal);
}

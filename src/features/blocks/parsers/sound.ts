import type Parser from "tree-sitter";

import {
  getFieldAccess,
  getVariableDeclarator,
  parseJavaSource,
  shortConstructorInvocation,
  typeBaseName,
} from "#core/java";

import { createConstantResolver, type ConstantResolver } from "./constants.ts";

const SOUND_PARAMETERS = ["soundType", "blockSoundSet"];
const SOUND_PARAMETER_TYPES = ["SoundType", "ResourceKey"];

export function parseSoundTypes(
  blockSetSource: string | undefined,
  woodTypeSource: string | undefined,
  constants: ConstantResolver = createConstantResolver({}),
): Map<string, string> {
  const blockSets = parseBlockSetTypes(blockSetSource, constants);
  return new Map([...blockSets, ...parseWoodTypes(woodTypeSource, blockSets, constants)]);
}

function parseBlockSetTypes(source: string | undefined, constants: ConstantResolver): Map<string, string> {
  return parseSoundFields(
    source,
    "BlockSetType",
    constants,
    (args, index, fallback) => constants.resolve(args[index]) ?? fallback,
  );
}

function parseWoodTypes(
  source: string | undefined,
  blockSets: Map<string, string>,
  constants: ConstantResolver,
): Map<string, string> {
  return parseSoundFields(source, "WoodType", constants, (args, index, fallback) => {
    const set = blockSet(args[1]);
    return constants.resolve(args[index]) ?? fallback ?? (set ? blockSets.get(set) : undefined);
  });
}

function parseSoundFields(
  source: string | undefined,
  typeName: string,
  constants: ConstantResolver,
  resolve: (args: Parser.SyntaxNode[], index: number, fallback: string | null) => string | null | undefined,
): Map<string, string> {
  const sounds = new Map<string, string>();
  if (!source) return sounds;

  const tree = parseJavaSource(source);
  const index = soundParameterIndex(tree);
  if (index < 0) return sounds;
  const fallback = constructorSound(tree, index, constants);

  for (const field of tree.rootNode.descendantsOfType("field_declaration")) {
    const type = field.childForFieldName("type");
    if (!type || typeBaseName(type) !== typeName) continue;
    const declarator = getVariableDeclarator(field);
    const creation = declarator?.value.descendantsOfType("object_creation_expression")[0];
    if (!declarator || !creation) continue;
    const args = creation.childForFieldName("arguments")?.namedChildren ?? [];
    const sound = resolve(args, index, fallback);
    if (sound) sounds.set(declarator.name, sound);
  }
  return sounds;
}

/** Index of the sound component in the record header, or a constructor for plain classes. */
function soundParameterIndex(tree: Parser.Tree): number {
  for (const record of tree.rootNode.descendantsOfType("record_declaration")) {
    const index = parameterIndex(record.childForFieldName("parameters"));
    if (index >= 0) return index;
  }
  for (const constructor of tree.rootNode.descendantsOfType("constructor_declaration")) {
    const index = parameterIndex(constructor.childForFieldName("parameters"));
    if (index >= 0) return index;
  }
  return -1;
}

function parameterIndex(parameters: Parser.SyntaxNode | null): number {
  return (
    parameters?.namedChildren.findIndex(parameter => {
      const name = parameter.childForFieldName("name")?.text ?? "";
      const type = parameter.childForFieldName("type");
      return SOUND_PARAMETERS.includes(name) || (type !== null && SOUND_PARAMETER_TYPES.includes(typeBaseName(type)));
    }) ?? -1
  );
}

/** Default sound from the short `this(...)` constructor, e.g. `new WoodType("oak", set)`. */
function constructorSound(tree: Parser.Tree, index: number, constants: ConstantResolver): string | null {
  const args = shortConstructorInvocation(tree)?.childForFieldName("arguments")?.namedChildren ?? [];
  return constants.resolve(args[index]);
}

function blockSet(node: Parser.SyntaxNode | undefined): string | null {
  const access = getFieldAccess(node);
  return access?.object === "BlockSetType" ? access.field : null;
}

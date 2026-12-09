import type Parser from "tree-sitter";

import { getClassHierarchy } from "#core/classfile";
import { fieldAccessOrText, findMethodDeclaration, findFieldAccess, getFieldAccess, parseJavaSource } from "#core/java";
import type { ClassRef, FeatureModule } from "#core/pipeline/module";
import type { Jar } from "#core/zip";
import { createConstantResolver } from "#features/blocks/parsers/constants";
import { parseSoundTypes } from "#features/blocks/parsers/sound";
import { parseStateCondition } from "#features/blocks/parsers/state-conditions";
import { buildConditionalMap, collapseEquivalentValues } from "#features/blocks/shapes/conditions";
import { canonicalStateValue } from "#features/blocks/shapes/directions";
import { createSources } from "#features/blocks/shapes/sources";
import { enumerateStates, getCachedSchema, type StateSchema } from "#features/blocks/shapes/state";
import type { BlockModuleImpl } from "#features/blocks/types";
import type { BlockData } from "#types/block";
import type { ConditionalValue } from "#types/value";

const BLOCK_PREFIX = "net/minecraft/world/level/block/";
const BLOCK_SET_TYPE = "net/minecraft/world/level/block/state/properties/BlockSetType";
const WOOD_TYPE = "net/minecraft/world/level/block/state/properties/WoodType";
const STATIC_CLASS_REFS: ClassRef[] = [
  { key: "blockSetType", names: [BLOCK_SET_TYPE] },
  { key: "woodType", names: [WOOD_TYPE] },
  { key: "soundType", names: ["net/minecraft/world/level/block/SoundType"], optional: true },
  {
    key: "blockSoundSets",
    names: ["net/minecraft/world/level/block/sounds/BlockSoundSets"],
    optional: true,
  },
];

export const soundModule: FeatureModule<BlockData> = {
  id: "block.sound",
  group: "block",
  properties: ["soundType"],
  requires: ["shared.collision-shapes"],
  classes: ({ zip }) => [...STATIC_CLASS_REFS, ...soundOverrideClassRefs(zip)],
  create(ctx) {
    const constants = createConstantResolver({
      SoundType: ctx.source("soundType"),
      BlockSoundSets: ctx.source("blockSoundSets"),
    });
    const sounds = parseSoundTypes(ctx.source("blockSetType"), ctx.source("woodType"), constants);
    const sources = createSources(ctx);
    const schemaCache = new Map<string, StateSchema>();
    const impl: BlockModuleImpl = {
      initDefaults(props, parsed) {
        const value = parsed.get("soundType");
        const resolved =
          value?.kind === "enum" ? (constants.resolveField(value.object, value.field) ?? value.value) : null;
        props.soundType = resolved ?? "stone";
      },
      prepareProps(props, { field }) {
        const inferred = inferSoundType(field, sounds);
        if (inferred) props.soundType = inferred;
      },
      setters: {
        sound(props, { args }) {
          const sound = constants.resolve(args[0]) ?? fieldAccessOrText(args[0]);
          if (sound) props.soundType = sound;
        },
        noSound(props) {
          props.soundType = "empty";
        },
      },
      apply(row, _ctx, { candidate, props }) {
        const internal = candidate.className ? sources.internalName(candidate.className) : undefined;
        const source = internal ? sources.source(internal) : undefined;
        if (internal && source) {
          const schema = getCachedSchema(schemaCache, sources, internal);
          const conditional = parseStateSoundType(source, schema, constants);
          if (conditional) {
            row.soundType = conditional;
            return;
          }
        }
        row.soundType = props.soundType;
      },
    };
    return impl;
  },
};

/** Classes that override getSoundType above BlockBehaviour. */
function soundOverrideClassRefs(zip: Jar): ClassRef[] {
  const refs: ClassRef[] = [];
  for (const [name, info] of getClassHierarchy(zip, BLOCK_PREFIX).entries()) {
    if (name === `${BLOCK_PREFIX}state/BlockBehaviour` || !info.methodNames.has("getSoundType")) continue;
    refs.push({ key: name, names: [name] });
  }
  return refs;
}

/**
 * Reads a per-state `getSoundType` override. Conditions are limited to one block-state
 * property per ternary; anything else keeps the builder sound.
 */
export function parseStateSoundType(
  source: string,
  schema: StateSchema,
  constants: ReturnType<typeof createConstantResolver>,
): ConditionalValue<string> | null {
  const method = findMethodDeclaration(parseJavaSource(source), "getSoundType");
  const body = method?.childForFieldName("body");
  const returned = body?.descendantsOfType("return_statement")[0]?.namedChildren[0];
  if (!returned) return null;

  const states = enumerateStates(schema);
  const rows: Array<{ values: ReadonlyMap<string, string>; value: string }> = [];
  for (const state of states) {
    const value = evaluateSoundNode(returned, state.values, schema, constants);
    if (value === null) return null;
    rows.push({ values: state.values, value });
  }
  if (rows.length === 0) return null;

  const order = new Map(schema.properties.map((property, index) => [property.name, index]));
  return collapseEquivalentValues(
    buildConditionalMap(rows, { order: name => order.get(name) ?? 1000 }),
    canonicalStateValue,
  );
}

function evaluateSoundNode(
  node: Parser.SyntaxNode,
  values: ReadonlyMap<string, string>,
  schema: StateSchema,
  constants: ReturnType<typeof createConstantResolver>,
): string | null {
  if (node.type === "parenthesized_expression") {
    const inner = node.namedChildren[0];
    return inner ? evaluateSoundNode(inner, values, schema, constants) : null;
  }
  if (node.type === "ternary_expression") {
    const matched = conditionMatches(node.childForFieldName("condition"), values, schema);
    if (matched === null) return null;
    const branch = matched ? node.childForFieldName("consequence") : node.childForFieldName("alternative");
    return branch ? evaluateSoundNode(branch, values, schema, constants) : null;
  }
  const access = getFieldAccess(node);
  if (access?.object === "SoundType") {
    return constants.resolveField(access.object, access.field) ?? access.field.toLowerCase();
  }
  return null;
}

function conditionMatches(
  node: Parser.SyntaxNode | null | undefined,
  values: ReadonlyMap<string, string>,
  schema: StateSchema,
): boolean | null {
  const condition = parseStateCondition(node, schema);
  if (!condition) return null;
  for (const key of condition.trueKeys) {
    const [name, value] = splitKey(key);
    if (name && values.get(name) === value) return true;
  }
  for (const key of condition.falseKeys) {
    const [name, value] = splitKey(key);
    if (name && values.get(name) === value) return false;
  }
  return null;
}

function splitKey(key: string): [string | undefined, string | undefined] {
  const separator = key.indexOf("=");
  return separator < 0 ? [undefined, undefined] : [key.slice(0, separator), key.slice(separator + 1)];
}

function inferSoundType(node: Parser.SyntaxNode, sounds: Map<string, string>): string | null {
  const access = findFieldAccess(node, ["BlockSetType", "WoodType"]);
  const field = access?.field;
  return field ? (sounds.get(field) ?? null) : null;
}

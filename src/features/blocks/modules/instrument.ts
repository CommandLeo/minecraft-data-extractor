import type Parser from "tree-sitter";

import { fieldAccessOrText, getMethodArguments, isConstantName, parseJavaSource } from "#core/java";
import type { FeatureModule } from "#core/pipeline/module";
import { createConstantResolver } from "#features/blocks/parsers/constants";
import type { BlockModuleImpl } from "#features/blocks/types";
import type { BlockData } from "#types/block";

import { extractPropertySwitches } from "./switches.ts";

export const instrumentModule: FeatureModule<BlockData> = {
  id: "block.instrument",
  group: "block",
  properties: ["instrument"],
  classes: [
    { key: "noteBlock", names: ["net/minecraft/world/level/block/NoteBlock"], optional: true },
    {
      key: "noteBlockInstrument",
      names: ["net/minecraft/world/level/block/state/properties/NoteBlockInstrument"],
      optional: true,
    },
  ],
  create(ctx) {
    const constants = createConstantResolver({
      NoteBlock: ctx.source("noteBlock"),
      NoteBlockInstrument: ctx.source("noteBlockInstrument"),
    });
    const switches = parseInstrumentSwitches(ctx.source("blocks"));
    const impl: BlockModuleImpl = {
      initDefaults(props, parsed) {
        const value = parsed.get("instrument");
        const resolved =
          value?.kind === "enum" ? (constants.resolveField(value.object, value.field) ?? value.value) : null;
        props.instrument = resolved ?? "harp";
      },
      setters: {
        instrument(props, { args }) {
          // Weathering collections resolve their instrument per variant in finalizeProps.
          if (args[0]?.descendantsOfType("switch_expression").length) return;
          const value = constants.resolve(args[0]) ?? fieldAccessOrText(args[0]);
          if (value) props.instrument = value;
        },
      },
      finalizeProps(props, variant, state) {
        if (!variant || variant.kind !== "weather") return;
        const fieldName = state.declaration.namedChildren
          .find(child => child.type === "variable_declarator")
          ?.childForFieldName("name")?.text;
        const switched = fieldName ? switches.get(fieldName)?.get(variant.state) : undefined;
        if (typeof switched === "string") props.instrument = switched;
      },
      apply(row, _ctx, { props }) {
        row.instrument = props.instrument;
      },
    };
    return impl;
  },
};

/** Per-weathering-state instrument switches, following ofLegacyCopy/ofFullCopy references. */
function parseInstrumentSwitches(source: string | undefined): Map<string, Map<string, number | string>> {
  const resolved = new Map<string, Map<string, number | string>>();
  if (!source) return resolved;

  const tree = parseJavaSource(source);
  const own = new Map<string, Map<string, number | string>>();
  const references = new Map<string, string>();
  for (const field of tree.rootNode.descendantsOfType("field_declaration")) {
    const name = field.namedChildren
      .find(child => child.type === "variable_declarator")
      ?.childForFieldName("name")?.text;
    if (!name) continue;
    const switched = extractPropertySwitches(field).get("instrument");
    if (switched) own.set(name, switched);
    else {
      const reference = copyReference(field);
      if (reference) references.set(name, reference);
    }
  }

  const resolve = (name: string, seen: Set<string>): Map<string, number | string> | undefined => {
    if (seen.has(name)) return undefined;
    seen.add(name);
    const direct = own.get(name);
    if (direct) return direct;
    const reference = references.get(name);
    return reference ? resolve(reference, seen) : undefined;
  };

  for (const name of new Set([...own.keys(), ...references.keys()])) {
    const switched = resolve(name, new Set());
    if (switched) resolved.set(name, switched);
  }
  return resolved;
}

function copyReference(field: Parser.SyntaxNode): string | null {
  for (const invocation of field.descendantsOfType("method_invocation")) {
    const name = invocation.childForFieldName("name")?.text;
    if (name !== "ofLegacyCopy" && name !== "ofFullCopy") continue;
    const arg = getMethodArguments(invocation)[0];
    if (!arg) continue;
    const direct = arg.type === "identifier" ? arg.text : arg.childForFieldName("field")?.text;
    if (direct && isConstantName(direct)) return direct;
    const identifiers = arg.descendantsOfType("identifier").filter(node => isConstantName(node.text));
    if (identifiers[0]) return identifiers[0].text;
  }
  return null;
}

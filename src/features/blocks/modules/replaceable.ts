import type Parser from "tree-sitter";

import { getClassHierarchy } from "#core/classfile";
import { parseJavaSource, typeBaseName } from "#core/java";
import type { ClassRef, FeatureModule, ModuleContext } from "#core/pipeline/module";
import type { Jar } from "#core/zip";
import { buildConditionalMap, collapseEquivalentValues } from "#features/blocks/shapes/conditions";
import { createShapeContext } from "#features/blocks/shapes/context";
import { canonicalStateValue } from "#features/blocks/shapes/directions";
import { UnsupportedShape } from "#features/blocks/shapes/evaluator";
import { enumerateStates, getCachedSchema, type ClassSources } from "#features/blocks/shapes/state";
import type { BlockModuleImpl } from "#features/blocks/types";
import type { BlockData } from "#types/block";

const BLOCK_PREFIX = "net/minecraft/world/level/block/";
const BLOCK_BEHAVIOUR = `${BLOCK_PREFIX}state/BlockBehaviour`;

export const replaceableModule: FeatureModule<BlockData> = {
  id: "block.replaceable",
  group: "block",
  properties: ["replaceable"],
  requires: ["block.material", "shared.collision-shapes"],
  classes: ({ zip }) => replaceableClassRefs(zip),
  create(ctx) {
    const { sources, evaluator, schemaCache } = createShapeContext(ctx);
    const impl: BlockModuleImpl = {
      apply(row, _ctx, { candidate, props }) {
        row.replaceable = props.replaceable;
        const internal = candidate.className ? sources.internalName(candidate.className) : undefined;
        if (!internal || !candidate.className) return;
        if (!ctx.classHierarchy.overridesMethod(candidate.className, "canBeReplaced")) return;
        const target = placementClass(ctx, sources, internal);
        if (!target) return;

        const schemaInternal = sources.source(internal) ? internal : target;
        const schema = getCachedSchema(schemaCache, sources, schemaInternal);
        const order = new Map(schema.properties.map((property, index) => [property.name, index]));
        const methodCandidate = target === internal ? candidate : { ...candidate, className: target };
        const rows = enumerateStates(schema).map(state => {
          let result: { value: boolean } | null = null;
          try {
            result = evaluator.placementBooleanMethod(
              methodCandidate,
              schema,
              state,
              "canBeReplaced",
              props.replaceable,
            );
          } catch (error) {
            if (!(error instanceof UnsupportedShape) && !(error instanceof RangeError)) throw error;
          }
          // Unknown placement details keep the builder value for that state.
          return { values: state.values, value: result?.value ?? props.replaceable };
        });
        if (rows.length === 0) return;

        row.replaceable = collapseEquivalentValues(
          buildConditionalMap(rows, { order: name => order.get(name) ?? 1000 }),
          canonicalStateValue,
        );
      },
    };
    return impl;
  },
};

function placementClass(ctx: ModuleContext, sources: ClassSources, internal: string): string | null {
  let current: string | null = internal;
  while (current && current !== BLOCK_BEHAVIOUR) {
    const source = sources.source(current);
    if (source && readPlacementMethod(source)) return current;
    current = ctx.classHierarchy.superClass(current);
  }
  return null;
}

function readPlacementMethod(source: string): Parser.SyntaxNode | null {
  const tree = parseJavaSource(source);
  for (const method of tree.rootNode.descendantsOfType("method_declaration")) {
    if (method.childForFieldName("name")?.text !== "canBeReplaced") continue;
    const parameters = method.childForFieldName("parameters")?.namedChildren ?? [];
    if (
      parameters.some(parameter => {
        const type = parameter.childForFieldName("type");
        return type !== null && typeBaseName(type) === "BlockPlaceContext";
      })
    ) {
      return method;
    }
  }
  return null;
}

function replaceableClassRefs(zip: Jar): ClassRef[] {
  const refs: ClassRef[] = [];
  const hierarchy = getClassHierarchy(zip, BLOCK_PREFIX);
  for (const [name, info] of hierarchy.entries()) {
    if (name === BLOCK_BEHAVIOUR || !info.methodNames.has("canBeReplaced")) continue;
    refs.push({ key: name, names: [name] });
  }
  return refs;
}

import type Parser from "tree-sitter";

import {
  fieldAccessOrText,
  findFieldAccess,
  getFieldAccess,
  getMethodArguments,
  resolveArg,
  parseJavaSource,
} from "#core/java";
import type { FeatureModule } from "#core/pipeline/module";
import { createConstantResolver, type ConstantResolver } from "#features/blocks/parsers/constants";
import { parseStateCondition } from "#features/blocks/parsers/state-conditions";
import { createBlockSchemaResolver } from "#features/blocks/registry";
import { collapseEquivalentValues, mapConditional } from "#features/blocks/shapes/conditions";
import { canonicalStateValue } from "#features/blocks/shapes/directions";
import { createSources } from "#features/blocks/shapes/sources";
import { type StateSchema } from "#features/blocks/shapes/state";
import type { BlockModuleImpl } from "#features/blocks/types";
import { type DyeMapColors, parseDyeMapColors } from "#features/shared/map-colors";
import type { BlockData, ConditionalBoolean, EvaluatedBlockProperties, MapColorValue } from "#types/block";

import { colorOverride, extractPropertySwitches } from "./switches.ts";

const DYE_MAP_COLOR = {
  default: "color",
  terracotta: "terracotta",
} as const satisfies Record<keyof DyeMapColors, string>;

const DYE_MAP_COLOR_KIND = new Map<string, keyof DyeMapColors>(
  Object.entries(DYE_MAP_COLOR).map(([kind, placeholder]) => [placeholder, kind as keyof DyeMapColors]),
);

export const mapColorModule: FeatureModule<BlockData> = {
  id: "block.map-color",
  group: "block",
  properties: ["mapColor"],
  requires: ["block.class-traits", "block.support-shapes", "block.tags"],
  classes: [
    {
      key: "mapColor",
      names: ["net/minecraft/world/level/material/MapColor"],
      optional: true,
    },
    {
      key: "dyeColor",
      names: ["net/minecraft/world/item/DyeColor"],
      optional: true,
    },
  ],
  create(moduleCtx) {
    const mapColors = parseMapColors(moduleCtx.source("blocks"));
    const constants = createConstantResolver({ MapColor: moduleCtx.source("mapColor") });
    const dyeMapColors = parseDyeMapColors(moduleCtx.source("mapColor"), moduleCtx.source("dyeColor"));
    const sources = createSources(moduleCtx);
    const blocksSource = moduleCtx.source("blocks");
    const schemaFor = createBlockSchemaResolver(sources, blocksSource ? parseJavaSource(blocksSource) : undefined);
    const impl: BlockModuleImpl = {
      initDefaults(props, parsed) {
        const value = parsed.get("mapColor");
        const resolved =
          value?.kind === "enum" ? (constants.resolveField(value.object, value.field) ?? value.value) : null;
        props.mapColor = resolved ?? "none";
      },
      setters: {
        mapColor(props, { args }, state) {
          const schema = args[0]?.descendantsOfType("ternary_expression").length
            ? schemaFor(state.declaration)
            : undefined;
          const color = extractMapColorFromNode(
            args[0],
            state.evaluatedBlocksMap,
            constants,
            state.paramBinding,
            schema,
          );
          if (color) props.mapColor = collapseEquivalentValues(color, canonicalStateValue);
        },
      },
      finalizeProps(props, variant, state) {
        if (!variant) return;
        if (variant.kind === "color") {
          props.mapColor = resolveColorVariantMapColor(
            props.mapColor,
            variant.color,
            state.field,
            constants,
            dyeMapColors,
          );
          return;
        }

        const fieldName = state.field.namedChildren
          .find(child => child.type === "variable_declarator")
          ?.childForFieldName("name")?.text;
        const switched = fieldName ? resolveMapColor(mapColors, fieldName, variant.state) : undefined;
        if (typeof switched === "string") props.mapColor = switched;
      },
      apply(row, ctx, { candidate, props }) {
        let mapColor = props.mapColor;
        if (
          row.waterloggable &&
          row.topFaceFull !== undefined &&
          ctx.classHierarchy.isNonFullShape(candidate.className ?? "")
        ) {
          mapColor = withWaterloggedMapColor(mapColor, row.topFaceFull);
        }
        row.mapColor = mapColor;
      },
    };
    return impl;
  },
};

interface MapColorData {
  switches: Map<string, Map<string, string | number>>;
  referencesFor(name: string): string[];
}

function parseMapColors(source: string | undefined): MapColorData {
  const switches = new Map<string, Map<string, string | number>>();
  if (!source) return { switches, referencesFor: () => [] };

  const tree = parseJavaSource(source);
  const fields = tree.rootNode.descendantsOfType("field_declaration");
  const names = new Set<string>();
  const fieldsByName = new Map<string, Parser.SyntaxNode>();
  for (const field of fields) {
    const name = field.namedChildren
      .find(child => child.type === "variable_declarator")
      ?.childForFieldName("name")?.text;
    if (!name) continue;
    names.add(name);
    fieldsByName.set(name, field);
    const mapColor = extractPropertySwitches(field).get("mapColor");
    if (mapColor) switches.set(name, mapColor);
  }

  // Only variant blocks ask for references, so the per-field scan is deferred.
  const resolved = new Map<string, string[]>();
  const referencesFor = (name: string): string[] => {
    const cached = resolved.get(name);
    if (cached) return cached;
    const refs = new Set<string>();
    const field = fieldsByName.get(name);
    if (field) {
      for (const node of field.descendantsOfType("identifier")) {
        if (node.text !== name && names.has(node.text)) refs.add(node.text);
      }
      for (const node of field.descendantsOfType("field_access")) {
        const object = node.childForFieldName("object")?.text;
        if (object && object !== name && names.has(object)) refs.add(object);
      }
    }
    const value = [...refs];
    resolved.set(name, value);
    return value;
  };

  return { switches, referencesFor };
}

function resolveMapColor(
  data: MapColorData,
  fieldName: string,
  state: string,
  visited = new Set<string>(),
): string | number | undefined {
  if (visited.has(fieldName)) return undefined;
  visited.add(fieldName);

  const direct = data.switches.get(fieldName)?.get(state);
  if (direct !== undefined) return direct;
  for (const reference of data.referencesFor(fieldName)) {
    const value = resolveMapColor(data, reference, state, visited);
    if (value !== undefined) return value;
  }
  return undefined;
}

export function resolveColorVariantMapColor(
  mapColor: MapColorValue,
  color: string,
  field: Parser.SyntaxNode,
  constants?: ConstantResolver,
  dyeMapColors?: DyeMapColors,
): MapColorValue {
  const resolvedColor = colorOverride(field, color, constants);
  const resolvePlaceholder = (value: string): string => {
    const kind = DYE_MAP_COLOR_KIND.get(value);
    return kind ? (dyeMapColors?.[kind][resolvedColor] ?? resolvedColor) : value;
  };

  if (typeof mapColor === "object" && mapColor !== null) {
    const resolved: Record<string, MapColorValue> = {};
    for (const [key, value] of Object.entries(mapColor)) {
      resolved[key] = typeof value === "string" ? resolvePlaceholder(value) : value;
    }
    return resolved;
  }
  // A color variant only takes the dye color when its properties asked for it.
  return typeof mapColor === "string" ? resolvePlaceholder(mapColor) : mapColor;
}

/**
 * MapItem swaps a fluid-containing state to the fluid block when its support-shape up face is not
 * full. `topFaceFull` is that same check per state, so waterlogged blocks show water only where
 * the block leaves the top open.
 */
export function withWaterloggedMapColor(mapColor: MapColorValue, topFaceFull: ConditionalBoolean): MapColorValue {
  if (hasWaterloggedState(mapColor)) return mapColor;
  const waterlogged = mapConditional(topFaceFull, full => (full ? mapColor : "water"));
  if (waterlogged === mapColor) return mapColor;
  return { "waterlogged=true": waterlogged, "waterlogged=false": mapColor };
}

function hasWaterloggedState(value: MapColorValue): boolean {
  return typeof value === "object" && ("waterlogged=true" in value || "waterlogged=false" in value);
}

function extractMapColorFromNode(
  node: Parser.SyntaxNode | null | undefined,
  evaluatedBlocks: Map<string, EvaluatedBlockProperties>,
  constants: ConstantResolver,
  paramBinding?: Map<string, Parser.SyntaxNode>,
  schema?: StateSchema,
): MapColorValue | null {
  if (!node) return null;
  const resolved = resolveArg(node, paramBinding) || node;

  const invocations =
    resolved.type === "method_invocation" ? [resolved] : resolved.descendantsOfType("method_invocation");

  const waterlogged = invocations.find(i => i.childForFieldName("name")?.text === "waterloggedMapColor");
  if (waterlogged) {
    const args = getMethodArguments(waterlogged);
    const fallbackNode = args[0] ? resolveArg(args[0], paramBinding) || args[0] : null;
    const fallback = fallbackNode
      ? extractMapColorFromNode(fallbackNode, evaluatedBlocks, constants, paramBinding, schema)
      : "none";
    return {
      "waterlogged=true": "water",
      "waterlogged=false": typeof fallback === "string" ? fallback : "none",
    };
  }

  const ternary =
    resolved.type === "ternary_expression" ? resolved : resolved.descendantsOfType("ternary_expression")[0];
  if (ternary) {
    const condition = parseStateCondition(ternary.childForFieldName("condition"), schema);
    if (condition) {
      const consequence = ternary.childForFieldName("consequence");
      const alternative = ternary.childForFieldName("alternative");
      const thenValue = consequence
        ? extractMapColorFromNode(consequence, evaluatedBlocks, constants, paramBinding, schema)
        : null;
      const elseValue = alternative
        ? extractMapColorFromNode(alternative, evaluatedBlocks, constants, paramBinding, schema)
        : null;
      if (typeof thenValue === "string" && typeof elseValue === "string") {
        const result: Record<string, string> = {};
        for (const key of condition.trueKeys) result[key] = thenValue;
        for (const key of condition.falseKeys) result[key] = elseValue;
        return result;
      }
    }
  }

  // MapColor.DYE_TO_DEFAULT_COLOR.pick(color) uses the variant's dye color.
  const pick = invocations.find(i => i.childForFieldName("name")?.text === "pick");
  if (pick) {
    const arg = getMethodArguments(pick)[0];
    if (arg?.type === "identifier" && arg.text === "color") {
      const target = pick.childForFieldName("object")?.text ?? "";
      return target.includes("TERRACOTTA") ? DYE_MAP_COLOR.terracotta : DYE_MAP_COLOR.default;
    }
  }

  const defaultMapColor = invocations.find(i => i.childForFieldName("name")?.text === "defaultMapColor");
  if (defaultMapColor) {
    const object = defaultMapColor.childForFieldName("object");
    let baseName: string | undefined;
    if (object?.type === "identifier") baseName = object.text;
    else if (object?.type === "field_access") baseName = object.childForFieldName("field")?.text ?? object.text;
    else if (object) {
      baseName = object
        .descendantsOfType("identifier")
        .find(n => n.text === n.text.toUpperCase() && n.text.length > 1)?.text;
    }
    if (baseName) {
      const base =
        evaluatedBlocks.get(baseName) ||
        evaluatedBlocks.get(baseName.toLowerCase()) ||
        evaluatedBlocks.get(baseName.toUpperCase());
      if (base?.mapColor) {
        if (typeof base.mapColor === "string") {
          if (base.mapColor !== "none" && !base.mapColor.includes("(")) return base.mapColor;
        } else {
          // defaultMapColor() returns the default state's color, which for a pillar is the vertical axis.
          const axisVertical = (base.mapColor as Record<string, MapColorValue>)["axis=vertical"];
          return typeof axisVertical === "string" ? axisVertical : { ...base.mapColor };
        }
      }
    }
  }

  // color.getMapColor() and bare `color` depend on the variant; finalize applies colorOverride.
  if (resolved.text.includes("getTerracottaColor")) return DYE_MAP_COLOR.terracotta;
  if (resolved.text.includes("color.") || resolved.text === "color") return DYE_MAP_COLOR.default;

  const access = getFieldAccess(resolved) || findFieldAccess(resolved, ["MapColor", "DyeColor"]);
  if (access) {
    return constants.resolveField(access.object, access.field) ?? access.field.toLowerCase();
  }

  if (paramBinding) {
    for (const [parameter, bound] of paramBinding) {
      if (resolved.text === parameter || resolved.text.includes(parameter)) {
        const color = extractMapColorFromNode(bound, evaluatedBlocks, constants, undefined, schema);
        if (color) return color;
      }
    }
  }

  const text = fieldAccessOrText(resolved) ?? "";
  if (
    text &&
    !text.includes("->") &&
    !text.includes("part") &&
    !text.startsWith("var") &&
    !text.includes("defaultmapcolor") &&
    !text.includes("(") &&
    !text.includes(")")
  ) {
    return text;
  }
  return null;
}

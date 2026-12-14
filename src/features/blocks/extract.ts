import type Parser from "tree-sitter";

import { findFieldAccess, getMethodArguments, getVariableDeclarator, parseJavaSource, typeBaseName } from "#core/java";
import { formatCount, printDetail, printWarning } from "#core/log";
import type { FeatureModule, ModuleContext, ModuleImpl } from "#core/pipeline/module";
import { colorVariants, weatheringVariants } from "#core/variants";
import type { DyeColorData } from "#features/shared/dye-colors";
import type { WeatheringPrefixData } from "#features/shared/weathering-prefixes";
import type { BlockData, EvaluatedBlockProperties } from "#types/block";

import { parseBlockPropertyDefaults } from "./defaults.ts";
import { buildSetterMap, createDefaultProps, evaluateProperties } from "./evaluate.ts";
import { classTraitsModule } from "./modules/class-traits.ts";
import { collisionShapesModule } from "./modules/collision-shapes.ts";
import { collisionModule } from "./modules/collision.ts";
import { comparatorModule } from "./modules/comparator.ts";
import { connectionsModule } from "./modules/connections.ts";
import { blockContainerModule } from "./modules/container.ts";
import { damageModule } from "./modules/damage.ts";
import { destroyModule } from "./modules/destroy.ts";
import { experienceModule } from "./modules/experience.ts";
import { fireModule } from "./modules/fire.ts";
import { fluidFlowModule } from "./modules/fluid-flow.ts";
import { structureGenerationModule, naturalGenerationModule } from "./modules/generation.ts";
import { grassModule } from "./modules/grass.ts";
import { hopperItemPickupModule } from "./modules/hopper-item-pickup.ts";
import { instrumentModule } from "./modules/instrument.ts";
import { interactionsModule } from "./modules/interactions.ts";
import { isValidSpawnModule } from "./modules/is-valid-spawn.ts";
import { blockItemPresenceModule } from "./modules/item-presence.ts";
import { lightTraitsModule } from "./modules/light-traits.ts";
import { lightModule } from "./modules/light.ts";
import { blockLootTableModule } from "./modules/loot-table.ts";
import { mapColorModule } from "./modules/map-color.ts";
import { materialModule } from "./modules/material.ts";
import { movementModule } from "./modules/movement.ts";
import { pathfindingModule } from "./modules/pathfinding.ts";
import { placementConditionsModule } from "./modules/placement.ts";
import { pushModule } from "./modules/push.ts";
import { randomTicksModule } from "./modules/random-ticks.ts";
import { redstoneModule } from "./modules/redstone.ts";
import { blockRegistryModule, type BlockRegistryData } from "./modules/registry.ts";
import { replaceableByLavaModule } from "./modules/replaceable-by-lava.ts";
import { replaceableModule } from "./modules/replaceable.ts";
import { solidRenderModule } from "./modules/solid-render.ts";
import { soundModule } from "./modules/sound.ts";
import { suffocationModule } from "./modules/suffocation.ts";
import { supportShapesModule } from "./modules/support-shapes.ts";
import { blockTagsModule } from "./modules/tags.ts";
import {
  collectBlockHelperClasses,
  collectDynamicBlockMethods,
  extractBlockClassName,
  findBlockId,
  resolveBlockDisplayName,
} from "./registry.ts";
import type { BlockCandidate, BlockModuleImpl, BlockRowState, BlockVariant, PropertyDefault } from "./types.ts";

export const blockModules: FeatureModule<BlockData>[] = [
  blockRegistryModule,
  destroyModule,
  movementModule,
  collisionModule,
  collisionShapesModule,
  supportShapesModule,
  solidRenderModule,
  connectionsModule,
  materialModule,
  replaceableModule,
  replaceableByLavaModule,
  randomTicksModule,
  fireModule,
  damageModule,
  interactionsModule,
  grassModule,
  soundModule,
  mapColorModule,
  instrumentModule,
  lightModule,
  isValidSpawnModule,
  lightTraitsModule,
  classTraitsModule,
  blockContainerModule,
  comparatorModule,
  pushModule,
  suffocationModule,
  pathfindingModule,
  hopperItemPickupModule,
  redstoneModule,
  blockTagsModule,
  fluidFlowModule,
  placementConditionsModule,
  blockItemPresenceModule,
  blockLootTableModule,
  structureGenerationModule,
  naturalGenerationModule,
  experienceModule,
];

const SUPPORTED_TYPES = new Set(["Block", "ColorCollection", "WeatheringCopperCollection"]);

export function extractBlockRows(
  ctx: ModuleContext,
  impls: Map<string, ModuleImpl<BlockData, BlockRowState>>,
): BlockData[] {
  const source = ctx.source("blocks");
  if (!source) throw new Error("Blocks.java was not decompiled");
  const blockIds = ctx.data<BlockRegistryData>("block.registry").blockIds;
  const propertyDefaults = parseBlockPropertyDefaults(ctx.source("blockBehaviour"));
  const implList = [...impls.values()] as BlockModuleImpl[];
  const defaultProps = createDefaultProps(implList, propertyDefaults);
  const setters = buildSetterMap(implList);
  const dyeColors = ctx.data<DyeColorData>("shared.dye-colors").colors;
  const weathering = ctx.data<WeatheringPrefixData>("shared.weathering-prefixes");

  const tree = parseJavaSource(source);
  const dynamicMethods = collectDynamicBlockMethods(tree);
  const helperClasses = collectBlockHelperClasses(tree);
  const evaluatedBlocksMap = new Map<string, EvaluatedBlockProperties>();
  const blocks = new Map<string, BlockData>();

  const fields = tree.rootNode.descendantsOfType("field_declaration").filter(field => {
    const type = field.childForFieldName("type");
    return type !== null && SUPPORTED_TYPES.has(typeBaseName(type));
  });
  const skipped = tree.rootNode.descendantsOfType("field_declaration").filter(field => {
    const type = field.childForFieldName("type");
    const typeName = type ? typeBaseName(type) : "";
    if (!typeName || SUPPORTED_TYPES.has(typeName)) return false;
    const value = getVariableDeclarator(field)?.value;
    if (!value || value.type !== "method_invocation") return false;
    return getMethodArguments(value).some(arg => findFieldAccess(arg, ["BlockItemIds", "BlockIds"]) !== null);
  });
  if (skipped.length > 0) {
    const names = skipped.map(field => getVariableDeclarator(field)?.name ?? "?").slice(0, 5);
    printWarning(
      `block extractor skipped ${formatCount(skipped.length)} unsupported block fields: ${names.join(", ")}${
        skipped.length > names.length ? ", ..." : ""
      }`,
    );
  }
  printDetail(`extracting properties of ${formatCount(fields.length)} blocks`, 2);
  const progress = ctx.progress(fields.length, "blocks");
  let processed = 0;

  try {
    for (const field of fields) {
      const declarator = getVariableDeclarator(field);
      const fieldName = declarator?.name;
      progress.update(processed, fieldName?.toLowerCase());
      try {
        const type = field.childForFieldName("type");
        const typeText = type?.text;
        const typeName = type ? typeBaseName(type) : "";
        if (!typeText || !typeName || !SUPPORTED_TYPES.has(typeName)) continue;

        const value = declarator?.value;
        if (!fieldName || !value) continue;

        const fieldNameLower = fieldName.toLowerCase();
        const args = value.type === "method_invocation" ? getMethodArguments(value) : [];
        const argId = findBlockId(args, blockIds);
        if (!argId) throw new Error(`Block field ${fieldName} has no block id constant`);
        const className = extractBlockClassName(field, type, helperClasses);
        const methodName = value.type === "method_invocation" ? value.childForFieldName("name")?.text : null;
        const evaluateBaseProps = () => {
          const props = evaluateProperties(
            field,
            defaultProps,
            evaluatedBlocksMap,
            dynamicMethods,
            setters,
            implList,
            ctx,
            propertyDefaults,
          );
          evaluatedBlocksMap.set(fieldName, props);
          evaluatedBlocksMap.set(fieldNameLower, props);
          return props;
        };

        if (typeName === "Block") {
          const props = evaluateBaseProps();
          const blockId = argId;
          evaluatedBlocksMap.set(blockId, props);
          emit(
            blockId,
            props,
            null,
            field,
            fieldName,
            className,
            typeText,
            ctx,
            implList,
            propertyDefaults,
            evaluatedBlocksMap,
            blocks,
          );
          continue;
        }

        if (typeName === "ColorCollection") {
          let baseId = argId;
          if (baseId.startsWith("dyed_")) baseId = baseId.slice("dyed_".length);
          const emitColor = (variantId: string, props: EvaluatedBlockProperties, color: string) =>
            emit(
              variantId,
              props,
              { kind: "color", color },
              field,
              fieldName,
              className,
              typeText,
              ctx,
              implList,
              propertyDefaults,
              evaluatedBlocksMap,
              blocks,
            );

          if (methodName === "zipMap") {
            const lambda = args[args.length - 1];
            const pick = lambda
              ?.descendantsOfType("method_invocation")
              .find(i => i.childForFieldName("name")?.text === "pick");
            const baseCollection =
              pick?.childForFieldName("object")?.text ??
              lambda
                ?.descendantsOfType("identifier")
                .find(n => n.text === n.text.toUpperCase() && n.text !== "VALUES" && n.text.length > 1)?.text ??
              "";
            const fallback =
              (baseCollection && evaluatedBlocksMap.get(baseCollection)) ||
              (baseCollection && evaluatedBlocksMap.get(baseCollection.toLowerCase())) ||
              defaultProps;

            for (const { id: variantId, color } of colorVariants(baseId, dyeColors)) {
              const colorBase = baseCollection
                ? evaluatedBlocksMap.get(`${color}_${baseCollection.toLowerCase()}`)
                : undefined;
              const inherited = colorBase ?? fallback;
              emitColor(variantId, inherited, color);
            }
            continue;
          }

          const baseProps = evaluateBaseProps();

          for (const { id: variantId, color } of colorVariants(baseId, dyeColors)) {
            emitColor(variantId, baseProps, color);
          }
          continue;
        }

        const baseProps = evaluateBaseProps();

        const baseId = argId;
        for (const { id: variantId, prefix, state } of weatheringVariants(
          baseId,
          weathering.variants,
          weathering.specialNames,
        )) {
          emit(
            variantId,
            baseProps,
            { kind: "weather", prefix, state },
            field,
            fieldName,
            className,
            typeText,
            ctx,
            implList,
            propertyDefaults,
            evaluatedBlocksMap,
            blocks,
          );
        }
      } finally {
        progress.update(++processed, fieldName?.toLowerCase());
      }
    }
    progress.done();
  } finally {
    progress.close();
  }

  return Array.from(blocks.values()).toSorted((a, b) => a.id.localeCompare(b.id));
}

function emit(
  blockId: string,
  baseProps: EvaluatedBlockProperties,
  variant: BlockVariant | null,
  field: Parser.SyntaxNode,
  fieldName: string,
  className: string | null,
  typeText: string,
  ctx: ModuleContext,
  impls: BlockModuleImpl[],
  propertyDefaults: Map<string, PropertyDefault>,
  evaluatedBlocksMap: Map<string, EvaluatedBlockProperties>,
  blocks: Map<string, BlockData>,
): void {
  const props = structuredClone(baseProps);
  const candidate: BlockCandidate = {
    blockId,
    fieldName,
    fieldNameLower: fieldName.toLowerCase(),
    className,
    typeText,
    field,
    variant,
  };
  const state = { field, declaration: field, propertyDefaults, evaluatedBlocksMap, candidate, props, variant };

  for (const impl of impls) impl.finalizeProps?.(props, variant, state, ctx);
  evaluatedBlocksMap.set(blockId, props);

  const row: BlockData = { id: `minecraft:${blockId}`, name: resolveBlockDisplayName(blockId, ctx.lang) };
  for (const impl of impls) impl.apply?.(row, ctx, state);
  blocks.set(blockId, row);
}

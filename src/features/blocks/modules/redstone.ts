import type Parser from "tree-sitter";

import { getClassHierarchy, type ClassHierarchy } from "#core/classfile";
import { parseJavaSource } from "#core/java";
import type { ClassRef, FeatureModule } from "#core/pipeline/module";
import type { Jar } from "#core/zip";
import { evaluateStatePredicate } from "#features/blocks/parsers/predicates";
import { RedstoneReactionAnalyzer } from "#features/blocks/parsers/redstone-reaction";
import type { BlockModuleImpl } from "#features/blocks/types";
import type { BlockData, ConditionalBoolean, EvaluatedBlockProperties } from "#types/block";

const BLOCK_PREFIX = "net/minecraft/world/level/block/";
/** Update targets outside the block package that reacting classes delegate to. */
const EXTRA_CLASSES = [
  `${BLOCK_PREFIX}RailState`,
  "net/minecraft/world/level/redstone/RedstoneWireEvaluator",
  "net/minecraft/world/level/redstone/DefaultRedstoneWireEvaluator",
  "net/minecraft/world/level/redstone/ExperimentalRedstoneWireEvaluator",
];

export const redstoneModule: FeatureModule<BlockData> = {
  id: "block.redstone",
  group: "block",
  properties: ["conductsRedstone", "redirectsRedstoneDust", "emitsRedstonePower", "redstoneReaction"],
  requires: ["block.collision", "block.collision-shapes", "block.material", "block.class-traits", "block.tags"],
  classes: ({ zip }) => redstoneClassRefs(zip),
  create(moduleCtx) {
    const blocksSource = moduleCtx.source("blocks");
    const blocksTree = blocksSource ? parseJavaSource(blocksSource) : undefined;
    const trees = new Map<string, Parser.Tree>();
    for (const ref of redstoneClassRefs(moduleCtx.zip)) {
      const source = moduleCtx.source(ref.key);
      const name = ref.names[0]?.split("/").pop();
      if (source && name) trees.set(name, parseJavaSource(source));
    }
    const reactions = new RedstoneReactionAnalyzer(trees);
    const impl: BlockModuleImpl = {
      setters: {
        isRedstoneConductor(props, { args }) {
          const value = evaluateStatePredicate(args[0], blocksTree);
          if (value !== undefined) props.isRedstoneConductor = value;
        },
      },
      apply(row, ctx, { candidate, props }) {
        row.conductsRedstone = computeConductsRedstone(
          props,
          row.fullCube,
          ctx.classHierarchy.isNonFullShape(candidate.className ?? ""),
          row.hasCollision !== false,
          row.liquid ?? false,
        );
        const className = candidate.className ?? "";
        // Vanilla isSignalSource means the block can act as a signal source, not that it currently emits power.
        const signalSource = ctx.classHierarchy.overridesMethod(className, "isSignalSource");
        row.emitsRedstonePower = signalSource;
        row.redirectsRedstoneDust = computeRedirectsRedstoneDust(
          className,
          ctx.classHierarchy.overridesMethod(className, "shouldRedstoneWireConnectTo"),
          signalSource,
        );
        row.redstoneReaction = reactions.analyze(candidate.className);
      },
    };
    return impl;
  },
};

/** Classes whose reaction differs from their parent, plus every block-package ancestor. */
function reactionClassNames(hierarchy: ClassHierarchy): string[] {
  const names = new Set<string>();
  for (const [name] of hierarchy.entries()) {
    if (!hierarchy.overridesMethod(name, "neighborChanged")) continue;
    let current: string | null = name;
    while (current && current.startsWith(BLOCK_PREFIX)) {
      names.add(current);
      current = hierarchy.superClass(current);
    }
  }
  return [...names];
}

const classRefsByJar = new WeakMap<Jar, ClassRef[]>();

function redstoneClassRefs(zip: Jar): ClassRef[] {
  const cached = classRefsByJar.get(zip);
  if (cached) return cached;
  const refs = new Map<string, ClassRef>();
  const add = (name: string, optional = false) => {
    if (refs.has(name) || !zip.getEntry(`${name}.class`)) return;
    refs.set(name, { key: name, names: [name], optional });
  };
  for (const name of reactionClassNames(getClassHierarchy(zip, BLOCK_PREFIX))) add(name);
  for (const name of EXTRA_CLASSES) add(name, true);
  const result = [...refs.values()];
  classRefsByJar.set(zip, result);
  return result;
}

export function computeConductsRedstone(
  props: EvaluatedBlockProperties,
  fullCube: ConditionalBoolean | undefined,
  nonFullShape: boolean,
  hasCollision: boolean,
  liquid: boolean,
): ConditionalBoolean {
  if (props.isRedstoneConductor !== undefined) return props.isRedstoneConductor;
  if (fullCube !== undefined) return fullCube;
  // Only reached when collision shapes were not evaluated, such as after a shape failure.
  if (!hasCollision || liquid || nonFullShape) return false;
  return true;
}

export function computeRedirectsRedstoneDust(
  className: string,
  directionalOverride: boolean,
  signalSourceOverride: boolean,
): boolean | "directional" {
  if (directionalOverride) return className === "RedstoneWireBlock" ? true : "directional";
  return signalSourceOverride;
}

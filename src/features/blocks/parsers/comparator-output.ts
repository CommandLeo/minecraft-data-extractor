import type Parser from "tree-sitter";

import { findMethodDeclaration, parseJavaSource, unwrapExpression } from "#core/java";
import { rangeSet } from "#core/number-set";
import type { ClassSources, StateSchema } from "#features/blocks/shapes/state";
import type { ComparatorOutputValue, NumberRange } from "#types/block";

import type { ConstantResolver } from "./constants.ts";
import { evaluateConditionalNumber } from "./evaluators.ts";

const BASE_BEHAVIOUR = "net/minecraft/world/level/block/state/BlockBehaviour";
const FULL_RANGE: NumberRange = [0, 15];
/** Integer.MAX_VALUE: command success counts are not limited to the redstone range. */
const INTEGER_RANGE: NumberRange = [0, 2147483647];

/** Runtime outputs that the method body cannot express and that are not the 0-15 redstone range. */
const RUNTIME_OUTPUTS: Record<string, NumberRange> = {
  // Command success count.
  CommandBlock: INTEGER_RANGE,
  // Command minecart success count, or a container signal.
  DetectorRailBlock: INTEGER_RANGE,
  // item1Bit | item2Bit << 1 | item3Bit << 2
  ShelfBlock: [0, 7],
  // getLastInteractedSlot() + 1 over six slots.
  ChiseledBookShelfBlock: [0, 6],
};

interface ComparatorOutputContext {
  sources: ClassSources;
  constants: ConstantResolver;
  superClass(internalName: string): string | null;
  schema?: StateSchema;
  blocksTree?: Parser.Tree;
}

/**
 * Reads `hasAnalogOutputSignal`/`getAnalogOutputSignal` for a block class. A single state
 * expression is evaluated per state; anything that reads the level, a block entity or an entity
 * falls back to the full 0-15 range.
 */
export function parseComparatorOutput(
  className: string,
  context: ComparatorOutputContext,
): ComparatorOutputValue | null {
  const gate = findMethod(className, "hasAnalogOutputSignal", context);
  if (!gate || !hasOutput(gate.node)) return null;

  const output = findMethod(className, "getAnalogOutputSignal", context);
  // BlockBehaviour's default returns 0; only hasAnalogOutputSignal decides whether it is read.
  if (!output) return 0;

  const returns = output.node.childForFieldName("body")?.descendantsOfType("return_statement") ?? [];
  const expression = returns.length === 1 ? returns[0]?.namedChildren[0] : undefined;
  if (!expression) return runtimeOutput(className);

  const value = evaluateConditionalNumber(expression, {
    constants: context.constants,
    sources: context.sources,
    schema: context.schema,
    blocksTree: context.blocksTree,
    scope: output.internal,
  });
  return value ?? runtimeOutput(className);
}

function runtimeOutput(className: string): ComparatorOutputValue {
  return rangeSet(RUNTIME_OUTPUTS[className] ?? FULL_RANGE);
}

interface MethodRef {
  node: Parser.SyntaxNode;
  internal: string;
}

function findMethod(className: string, name: string, context: ComparatorOutputContext): MethodRef | null {
  let internal = context.sources.internalName(className) ?? null;
  while (internal && internal !== BASE_BEHAVIOUR) {
    const source = context.sources.source(internal);
    const node = source ? findMethodDeclaration(parseJavaSource(source), name) : null;
    if (node) return { node, internal };
    internal = context.superClass(internal);
  }
  return null;
}

function hasOutput(method: Parser.SyntaxNode): boolean {
  const expression = method.childForFieldName("body")?.descendantsOfType("return_statement")[0]?.namedChildren[0];
  return expression ? unwrapExpression(expression).text !== "false" : false;
}

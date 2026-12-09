import type Parser from "tree-sitter";

import type { ModuleContext, ModuleImpl } from "#core/pipeline/module";
import type { BlockData, EvaluatedBlockProperties } from "#types/block";

export type BlockVariant = { kind: "color"; color: string } | { kind: "weather"; prefix: string; state: string };

export interface BlockCandidate {
  /** Pure id without the minecraft: namespace. */
  blockId: string;
  fieldName: string;
  fieldNameLower: string;
  className: string | null;
  typeText: string;
  field: Parser.SyntaxNode;
  variant: BlockVariant | null;
}

export type PropertyDefault =
  | { kind: "number"; value: number }
  | { kind: "boolean"; value: boolean }
  | { kind: "enum"; value: string; object?: string; field?: string }
  | { kind: "other" };

export interface BlockEvalState {
  field: Parser.SyntaxNode;
  /** The outer block field declaration, even inside a preset helper. */
  declaration: Parser.SyntaxNode;
  propertyDefaults: Map<string, PropertyDefault>;
  evaluatedBlocksMap: Map<string, EvaluatedBlockProperties>;
  paramBinding?: Map<string, Parser.SyntaxNode>;
}

export interface DynamicBlockMethod {
  name: string;
  parameters: string[];
  propertiesNode: Parser.SyntaxNode;
}

export interface BlockRowState extends BlockEvalState {
  candidate: BlockCandidate;
  props: EvaluatedBlockProperties;
  variant: BlockVariant | null;
}

export interface SetterHandler {
  (
    props: EvaluatedBlockProperties,
    call: { name: string; args: Parser.SyntaxNode[]; node: Parser.SyntaxNode },
    state: BlockEvalState,
    ctx: ModuleContext,
  ): void;
}

export interface BlockModuleImpl extends ModuleImpl<BlockData, BlockRowState> {
  setters?: Record<string, SetterHandler>;
  initDefaults?(props: EvaluatedBlockProperties, parsed: Map<string, PropertyDefault>): void;
  prepareProps?(props: EvaluatedBlockProperties, state: BlockEvalState, ctx: ModuleContext): void;
  finalizeProps?(
    props: EvaluatedBlockProperties,
    variant: BlockVariant | null,
    state: BlockEvalState,
    ctx: ModuleContext,
  ): void;
}

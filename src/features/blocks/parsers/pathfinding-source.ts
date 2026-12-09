import type Parser from "tree-sitter";

import {
  fieldName,
  findMethodDeclaration,
  getMethodArguments,
  getNumberLiteral,
  nodeField,
  parseJavaSource,
  stringValue,
  unwrapExpression,
} from "#core/java";
import type { BlockIdConstants } from "#features/blocks/parsers/block-id-constants";
import type { StateSchema } from "#features/blocks/shapes/state";

import { fluidAtState, type FluidKind, type PathfindableKind } from "./pathfinding";

export interface PathEvalContext {
  kind: PathfindableKind;
  state: ReadonlyMap<string, string>;
  schema: StateSchema;
  fullCube: boolean;
  fluidKind: FluidKind;
  /** State property that makes the fluid water, e.g. `waterlogged`. */
  fluidProperty?: string;
  hasCollision: boolean;
  blockId: string;
  tags: ReadonlySet<string>;
  extendsClass(simpleName: string): boolean;
  doorOpenByHand: boolean;
  pathfindableLand: boolean;
}

interface FluidValue {
  kind: "fluid";
  fluid: "water" | "lava" | "none";
}

type Value = boolean | number | string | FluidValue | null;

export interface CompiledPathMethod {
  evaluate(ctx: PathEvalContext): Value;
  /** Raw block-state field names read by the method, such as `OPEN` or `LIT`. */
  reads: Set<string>;
}

export interface CompileOptions {
  blockIds: BlockIdConstants;
  /** Blocks field constant -> block id, including helper registrations. */
  blockNames?: ReadonlyMap<string, string>;
  /** BlockTags constant -> namespaced tag id. */
  tagIds: ReadonlyMap<string, string>;
  /** Unqualified method calls, such as `isBurningBlock`. */
  calls?: ReadonlyMap<string, (ctx: PathEvalContext) => Value>;
  /** Qualified calls, such as `CampfireBlock.isLitCampfire`. */
  staticCalls?: ReadonlyMap<string, (ctx: PathEvalContext) => Value>;
}

export function compilePathMethod(
  source: string | undefined,
  methodName: string,
  options: CompileOptions,
): CompiledPathMethod | null {
  if (!source) return null;
  const method = findMethodDeclaration(parseJavaSource(source), methodName);
  const body = method?.childForFieldName("body");
  if (!body) return null;
  const compiler = new Compiler(options);
  const run = compiler.statement(body);
  return { evaluate: ctx => run(ctx) ?? null, reads: compiler.reads };
}

export function defaultPathfindable(ctx: PathEvalContext): boolean {
  return ctx.kind === "water" ? fluidAtState(ctx.fluidKind, ctx.state, ctx.fluidProperty) === "water" : !ctx.fullCube;
}

class Compiler {
  readonly reads = new Set<string>();
  private readonly vars = new Map<string, (ctx: PathEvalContext) => Value>();

  constructor(private readonly options: CompileOptions) {}

  statement(node: Parser.SyntaxNode): (ctx: PathEvalContext) => Value | undefined {
    const type = node.type;
    if (type === "block") {
      const statements = node.namedChildren.map(child => this.statement(child));
      return ctx => {
        for (const statement of statements) {
          const value = statement(ctx);
          if (value !== undefined) return value;
        }
        return undefined;
      };
    }
    if (type === "if_statement") {
      const condition = this.value(nodeField(node, "condition"));
      const consequence = this.statement(nodeField(node, "consequence")!);
      const alternative = nodeField(node, "alternative");
      const alternate = alternative ? this.statement(alternative) : null;
      return ctx => (truthy(condition(ctx)) ? consequence(ctx) : alternate ? alternate(ctx) : undefined);
    }
    if (type === "return_statement") {
      const expression = node.namedChildren[0];
      const value = expression ? this.value(expression) : () => null;
      return value;
    }
    if (type === "local_variable_declaration") {
      for (const declarator of node.descendantsOfType("variable_declarator")) {
        const name = nodeField(declarator, "name")?.text;
        const initializer = nodeField(declarator, "value");
        if (name && initializer) this.vars.set(name, this.value(initializer));
      }
      return () => undefined;
    }
    if (type === "throw_statement") return () => null;
    if (type === "for_statement" || type === "enhanced_for_statement") return () => undefined;
    return () => undefined;
  }

  value(node: Parser.SyntaxNode | null | undefined): (ctx: PathEvalContext) => Value {
    if (!node) return () => null;
    const unwrapped = unwrapExpression(node);
    if (unwrapped !== node) return this.value(unwrapped);

    const type = unwrapped.type;
    if (type === "true") return () => true;
    if (type === "false") return () => false;
    if (type === "null_literal") return () => null;

    const number = getNumberLiteral(unwrapped);
    if (number !== null) return () => number;
    const text = stringValue(unwrapped);
    if (text !== null) return () => text;

    if (type === "identifier") {
      if (unwrapped.text === "type") return ctx => ctx.kind;
      if (unwrapped.text === "blockState" || unwrapped.text === "state" || unwrapped.text === "block") {
        return () => null;
      }
      const variable = this.vars.get(unwrapped.text);
      if (variable) return variable;
      return () => null;
    }

    if (type === "field_access") {
      const object = nodeField(unwrapped, "object")?.text;
      const field = nodeField(unwrapped, "field")?.text;
      if (!field) return () => null;
      if (object === "PathComputationType" || object === "PathType" || object === "FluidTags") {
        return () => field.toLowerCase();
      }
      if (object === "this" && field === "hasCollision") return ctx => ctx.hasCollision;
      if (object === "this" && field === "fluid") return ctx => fluidValue(ctx);
      return () => null;
    }

    if (type === "unary_expression") {
      const operator = unwrapped.child(0)?.text;
      const operand = this.value(unwrapped.child(1));
      if (operator === "!") return ctx => !truthy(operand(ctx));
      if (operator === "-") return ctx => -numberValue(operand(ctx));
      return operand;
    }

    if (type === "binary_expression") {
      const operator = unwrapped.child(1)?.text;
      const left = this.value(nodeField(unwrapped, "left"));
      const right = this.value(nodeField(unwrapped, "right"));
      if (operator === "&&") return ctx => truthy(left(ctx)) && truthy(right(ctx));
      if (operator === "||") return ctx => truthy(left(ctx)) || truthy(right(ctx));
      if (operator === "==") return ctx => equal(left(ctx), right(ctx));
      if (operator === "!=") return ctx => !equal(left(ctx), right(ctx));
      if (operator === "<") return ctx => numberValue(left(ctx)) < numberValue(right(ctx));
      if (operator === "<=") return ctx => numberValue(left(ctx)) <= numberValue(right(ctx));
      if (operator === ">") return ctx => numberValue(left(ctx)) > numberValue(right(ctx));
      if (operator === ">=") return ctx => numberValue(left(ctx)) >= numberValue(right(ctx));
      if (operator === "+") return ctx => numberValue(left(ctx)) + numberValue(right(ctx));
      return () => null;
    }

    if (type === "ternary_expression") {
      const condition = this.value(nodeField(unwrapped, "condition"));
      const consequence = this.value(nodeField(unwrapped, "consequence"));
      const alternative = this.value(nodeField(unwrapped, "alternative"));
      return ctx => (truthy(condition(ctx)) ? consequence(ctx) : alternative(ctx));
    }

    if (type === "instanceof_expression") {
      const right = unwrapped.namedChildren.find(child => child.type === "type_identifier");
      const name = right?.text;
      return ctx => (name ? ctx.extendsClass(name) : false);
    }

    if (type === "switch_expression") {
      const selector = this.value(unwrapped.namedChildren[0]);
      const block = unwrapped.namedChildren.find(child => child.type === "switch_block");
      if (!block) return () => null;
      const rules = block.namedChildren.filter(child => child.type === "switch_rule");
      return ctx => {
        const value = selector(ctx);
        let fallback: Value = null;
        for (const rule of rules) {
          const label = rule.namedChildren.find(child => child.type === "switch_label");
          const body = rule.namedChildren.find(child => child.type !== "switch_label");
          if (!label || !body) continue;
          if (label.text.includes("default")) {
            fallback = evaluateSwitchBody(body, this, ctx);
            continue;
          }
          const labels = label.namedChildren.map(child => child.text.toLowerCase());
          if (labels.includes(String(value))) return evaluateSwitchBody(body, this, ctx);
        }
        return fallback;
      };
    }

    if (type === "method_invocation") {
      return this.invocation(unwrapped);
    }

    return () => null;
  }

  private invocation(node: Parser.SyntaxNode): (ctx: PathEvalContext) => Value {
    const name = nodeField(node, "name")?.text;
    const objectNode = nodeField(node, "object");
    const object = objectNode?.text ?? "";
    const args = getMethodArguments(node);
    const first = args[0];

    if (name === "getValue" || name === "getValueOrElse") {
      const field = first ? fieldName(first) : null;
      if (field) this.reads.add(field);
      if (name === "getValueOrElse") {
        const fallback = this.value(args[1]);
        return ctx => {
          const value = stateValue(ctx, field);
          return value === null ? fallback(ctx) : value;
        };
      }
      return ctx => stateValue(ctx, field);
    }
    if (name === "hasProperty") {
      const field = first ? fieldName(first) : null;
      if (field) this.reads.add(field);
      return ctx => (field ? stateProperty(ctx, field) !== undefined : false);
    }
    if (name === "getFluidState") return ctx => fluidValue(ctx);
    if (name === "canOpenByHand") return ctx => ctx.doorOpenByHand;
    if (name === "isCollisionShapeFullBlock") return ctx => ctx.fullCube;

    if (name === "isPathfindable") {
      if (object === "this.fluid") return ctx => ctx.fluidKind !== "lava";
      if (object === "super") return ctx => defaultPathfindable(ctx);
      const kind = first ? pathComputationType(first) : null;
      if (kind === "land") return ctx => ctx.pathfindableLand;
      if (kind === "water") return ctx => fluidAtState(ctx.fluidKind, ctx.state, ctx.fluidProperty) === "water";
      if (kind === "air") return ctx => !ctx.fullCube;
    }

    if (name === "isAir" && (object === "blockState" || object === "state")) {
      const tag = this.tag("AIR");
      return ctx => (tag ? ctx.tags.has(tag) : ctx.blockId === "air");
    }

    if (name === "is") {
      if (object === "blockState" || object === "state") {
        const reference = first ? fieldAccess(first) : null;
        if (!reference) return () => false;
        if (reference.object === "Blocks") {
          const id = this.blockId(reference.field);
          return ctx => id !== null && ctx.blockId === id;
        }
        if (reference.object === "BlockTags") {
          const tag = this.tag(reference.field);
          return ctx => tag !== undefined && ctx.tags.has(tag);
        }
        return () => false;
      }
      if (object === "fluidState" || object === "this.fluid" || object.includes("getFluidState()")) {
        const reference = first ? fieldAccess(first) : null;
        if (reference?.object !== "FluidTags") return () => false;
        const fluid = reference.field.toLowerCase();
        return ctx => fluidValue(ctx).fluid === fluid;
      }
    }

    if (
      name === "isEmpty" &&
      (object === "fluidState" || object === "this.fluid" || object.includes("getFluidState()"))
    ) {
      return ctx => fluidValue(ctx).fluid === "none";
    }

    const staticCall = this.options.staticCalls?.get(`${object}.${name}`);
    if (staticCall) return staticCall;
    const call = name ? this.options.calls?.get(name) : undefined;
    return call ?? (() => null);
  }

  private tag(field: string): string | undefined {
    return this.options.tagIds.get(field);
  }

  private blockId(field: string): string | null {
    return (
      this.options.blockNames?.get(field) ??
      this.options.blockIds.itemIds.get(field) ??
      this.options.blockIds.ids.get(field) ??
      null
    );
  }
}

function evaluateSwitchBody(node: Parser.SyntaxNode, compiler: Compiler, ctx: PathEvalContext): Value {
  if (node.type === "expression_statement") {
    const expression = node.namedChildren[0];
    return expression ? compiler.value(expression)(ctx) : null;
  }
  if (node.type === "block") {
    const run = compiler.statement(node);
    return run(ctx) ?? null;
  }
  return null;
}

function stateProperty(ctx: PathEvalContext, field: string) {
  return ctx.schema.byField.get(field) ?? ctx.schema.properties.find(property => property.name === field.toLowerCase());
}

function stateValue(ctx: PathEvalContext, field: string | null): Value {
  if (!field) return null;
  const property = stateProperty(ctx, field);
  if (!property) return null;
  const value = ctx.state.get(property.name) ?? "";
  if (property.kind === "boolean") return value === "true";
  if (property.kind === "integer") return Number(value);
  return value;
}

function fieldAccess(node: Parser.SyntaxNode): { object: string; field: string } | null {
  const unwrapped = unwrapExpression(node);
  if (unwrapped.type !== "field_access") return null;
  const object = nodeField(unwrapped, "object")?.text;
  const field = nodeField(unwrapped, "field")?.text;
  return object && field ? { object, field } : null;
}

function pathComputationType(node: Parser.SyntaxNode): string | null {
  const access = fieldAccess(node);
  return access?.object === "PathComputationType" ? access.field.toLowerCase() : null;
}

function fluidValue(ctx: PathEvalContext): FluidValue {
  return { kind: "fluid", fluid: fluidAtState(ctx.fluidKind, ctx.state, ctx.fluidProperty) };
}

function truthy(value: Value): boolean {
  if (typeof value === "boolean") return value;
  if (typeof value === "number") return value !== 0;
  if (typeof value === "string") return value.length > 0;
  if (value === null) return false;
  return value.fluid !== "none";
}

function numberValue(value: Value): number {
  if (typeof value === "number") return value;
  if (typeof value === "boolean") return value ? 1 : 0;
  return 0;
}

function equal(left: Value, right: Value): boolean {
  if (typeof left === "object" && left !== null)
    return typeof right === "object" && right !== null && left.fluid === right.fluid;
  if (typeof right === "object" && right !== null) return false;
  return left === right;
}

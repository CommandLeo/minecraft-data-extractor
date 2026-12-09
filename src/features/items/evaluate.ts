import type Parser from "tree-sitter";

import { getMethodArguments } from "#core/java";
import type { ModuleContext } from "#core/pipeline/module";

import type { ItemProperties, ItemCandidate, ItemEvalState, ItemModuleImpl, ItemSetterHandler } from "./types.ts";

export function buildItemSetterMap(impls: Iterable<ItemModuleImpl>): Map<string, ItemSetterHandler[]> {
  const setters = new Map<string, ItemSetterHandler[]>();
  for (const impl of impls) {
    for (const [method, handler] of Object.entries(impl.setters ?? {})) {
      const list = setters.get(method) ?? [];
      list.push(handler);
      setters.set(method, list);
    }
  }
  return setters;
}

const helperMethodsCache = new WeakMap<Parser.SyntaxNode, Map<string, Parser.SyntaxNode[]>>();

/** Method declarations of the registry class, keyed by name. */
function helperMethods(classBody: Parser.SyntaxNode | undefined): Map<string, Parser.SyntaxNode[]> {
  if (!classBody) return new Map();
  let methods = helperMethodsCache.get(classBody);
  if (!methods) {
    methods = new Map();
    for (const method of classBody.namedChildren) {
      if (method.type !== "method_declaration") continue;
      const name = method.childForFieldName("name")?.text;
      if (name) methods.set(name, [...(methods.get(name) ?? []), method]);
    }
    helperMethodsCache.set(classBody, methods);
  }
  return methods;
}

/**
 * Method invocations of a field initializer plus those of same-class helpers it calls.
 * shortcut: helpers match by name, not overload signature; upgrade if overloads diverge.
 */
function collectInvocations(
  value: Parser.SyntaxNode | null,
  methods: ReadonlyMap<string, Parser.SyntaxNode[]>,
): Parser.SyntaxNode[] {
  const invocations: Parser.SyntaxNode[] = [];
  const expanded = new Set<number>();
  const visit = (node: Parser.SyntaxNode | null): void => {
    if (!node) return;
    if (node.type === "method_invocation") {
      visit(node.childForFieldName("object"));
      for (const arg of getMethodArguments(node)) visit(arg);
      invocations.push(node);
      const name = node.childForFieldName("name")?.text;
      for (const method of (name ? methods.get(name) : undefined) ?? []) {
        if (expanded.has(method.id)) continue;
        expanded.add(method.id);
        visit(method.childForFieldName("body"));
      }
      return;
    }
    for (const child of node.namedChildren) visit(child);
  };
  visit(value);
  return invocations;
}

export function evaluateItemProperties(
  valueNode: Parser.SyntaxNode | null,
  candidate: ItemCandidate,
  impls: ItemModuleImpl[],
  setters: Map<string, ItemSetterHandler[]>,
  ctx: ModuleContext,
  classBody?: Parser.SyntaxNode,
): ItemProperties {
  const props: ItemProperties = { stackSize: 0 };
  const state: ItemEvalState = { candidate, props, extra: {} };
  for (const impl of impls) impl.initProps?.(props, state, ctx);

  for (const invocation of collectInvocations(valueNode, helperMethods(classBody))) {
    const name = invocation.childForFieldName("name")?.text;
    const handlers = name ? setters.get(name) : undefined;
    if (!name || !handlers) continue;
    const args = getMethodArguments(invocation);
    for (const handler of handlers) handler(props, { name, args, node: invocation }, state, ctx);
  }

  for (const impl of impls) impl.finalizeProps?.(props, state, ctx);
  return props;
}

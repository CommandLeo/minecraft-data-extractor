import type Parser from "tree-sitter";

import { getMethodArguments, resolveArg } from "#core/java";
import type { ModuleContext } from "#core/pipeline/module";
import type { EvaluatedBlockProperties } from "#types/block";

import type { BlockEvalState, BlockModuleImpl, DynamicBlockMethod, PropertyDefault, SetterHandler } from "./types.ts";

export function createDefaultProps(
  impls: Iterable<BlockModuleImpl>,
  parsed: Map<string, PropertyDefault>,
): EvaluatedBlockProperties {
  const props = {} as EvaluatedBlockProperties;
  for (const impl of impls) impl.initDefaults?.(props, parsed);
  return props;
}

export function buildSetterMap(impls: Iterable<BlockModuleImpl>): Map<string, SetterHandler> {
  const setters = new Map<string, SetterHandler>();
  for (const impl of impls) {
    for (const [method, handler] of Object.entries(impl.setters ?? {})) {
      if (setters.has(method)) throw new Error(`Two block feature modules handle '${method}'`);
      setters.set(method, handler);
    }
  }
  return setters;
}

export function evaluateProperties(
  field: Parser.SyntaxNode,
  baseProps: EvaluatedBlockProperties,
  evaluatedBlocksMap: Map<string, EvaluatedBlockProperties>,
  dynamicMethods: Map<string, DynamicBlockMethod[]>,
  setters: Map<string, SetterHandler>,
  impls: BlockModuleImpl[],
  ctx: ModuleContext,
  propertyDefaults: Map<string, PropertyDefault>,
  paramBinding?: Map<string, Parser.SyntaxNode>,
  declaration = field,
): EvaluatedBlockProperties {
  const result: EvaluatedBlockProperties = { ...baseProps };
  const invocations = field.descendantsOfType("method_invocation");

  // Inherited properties (ofLegacyCopy / ofFullCopy)
  const copyInvocation = invocations.find(i => {
    const name = i.childForFieldName("name")?.text;
    return name === "ofLegacyCopy" || name === "ofFullCopy";
  });
  if (copyInvocation) {
    const arg = resolveArg(getMethodArguments(copyInvocation)[0], paramBinding);
    const baseName = getReferencedName(arg);
    if (baseName) {
      const inherited =
        evaluatedBlocksMap.get(baseName) ??
        evaluatedBlocksMap.get(baseName.toLowerCase()) ??
        evaluatedBlocksMap.get(baseName.toUpperCase());
      if (inherited) {
        Object.assign(result, structuredClone(inherited));
      }
    }
  }

  // Presets and registration helpers defined in Blocks.java
  for (const invocation of invocations) {
    const name = invocation.childForFieldName("name")?.text;
    if (!name) continue;
    const definitions = dynamicMethods.get(name);
    if (!definitions) continue;

    const callArgs = getMethodArguments(invocation);
    const definition = definitions.find(d => d.parameters.length === callArgs.length) ?? definitions[0];
    if (!definition) continue;

    const binding = new Map<string, Parser.SyntaxNode>();
    definition.parameters.forEach((parameter, index) => {
      const passed = resolveArg(callArgs[index], paramBinding);
      if (passed) binding.set(parameter, passed);
    });

    const preset = evaluateProperties(
      definition.propertiesNode,
      baseProps,
      evaluatedBlocksMap,
      dynamicMethods,
      setters,
      impls,
      ctx,
      propertyDefaults,
      binding,
      declaration,
    );
    Object.assign(result, structuredClone(preset));
  }

  const state: BlockEvalState = { field, declaration, propertyDefaults, evaluatedBlocksMap, paramBinding };
  for (const impl of impls) impl.prepareProps?.(result, state, ctx);

  for (const invocation of invocations) {
    const name = invocation.childForFieldName("name")?.text;
    const handler = name ? setters.get(name) : undefined;
    if (!handler || !name) continue;
    handler(
      result,
      { name, args: getMethodArguments(invocation).map(arg => resolveArg(arg, paramBinding) ?? arg), node: invocation },
      state,
      ctx,
    );
  }

  return result;
}

function getReferencedName(node: Parser.SyntaxNode | null | undefined): string | null {
  if (!node) return null;
  if (node.type === "identifier") return node.text;
  if (node.type === "field_access") {
    return node.childForFieldName("field")?.text ?? node.text;
  }
  const identifiers = node.descendantsOfType("identifier");
  return identifiers.find(n => n.text === n.text.toUpperCase() && n.text.length > 1)?.text ?? null;
}

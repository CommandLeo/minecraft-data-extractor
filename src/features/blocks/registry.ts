import type Parser from "tree-sitter";

import { findFieldAccess, getMethodArguments, typeBaseName } from "#core/java";

import type { BlockIdConstants } from "./parsers/block-id-constants.ts";
import { parseStateSchema, type ClassSources, type StateSchema } from "./shapes/state.ts";
import type { DynamicBlockMethod } from "./types.ts";

const BLOCK_ID_CLASSES = ["BlockItemIds", "BlockIds", "BlockItemId", "ItemIds"];

export function findBlockId(args: Parser.SyntaxNode[], constants: BlockIdConstants): string | null {
  for (const arg of args) {
    const access = findFieldAccess(arg, BLOCK_ID_CLASSES);
    if (!access) continue;
    const ids =
      access.object === "BlockIds" ? constants.ids : access.object === "BlockItemIds" ? constants.itemIds : null;
    if (!ids) throw new Error(`Unsupported block id holder ${access.object}.${access.field}`);
    const id = ids.get(access.field);
    if (!id) throw new Error(`Missing block id constant ${access.object}.${access.field}`);
    return id;
  }
  return null;
}

export function resolveBlockDisplayName(id: string, lang: Record<string, string>): string {
  const name = lang[`block.minecraft.${id}`] ?? wallBannerName(id, lang);
  if (!name) throw new Error(`Block ${id} has no display name`);
  return name;
}

/** Wall banners reuse the standing banner's translation key; vanilla has no block key for them. */
function wallBannerName(id: string, lang: Record<string, string>): string | undefined {
  const match = /^(.*)_wall_banner$/.exec(id);
  const name = match ? lang[`block.minecraft.${match[1]}_banner`] : undefined;
  if (!name) return undefined;
  // Vanilla drops the "wall" qualifier; only English puts it back. Other languages keep their own word.
  const english = (lang["language.code"] ?? "").toLowerCase().startsWith("en");
  return english ? name.replace(/ Banner$/, " Wall Banner") : name;
}

/** Resolves a block field's class to its state schema, caching by internal name. */
export function createBlockSchemaResolver(
  sources: ClassSources,
  blocksTree: Parser.Tree | undefined,
): (field: Parser.SyntaxNode) => StateSchema | undefined {
  const helperClasses = blocksTree ? collectBlockHelperClasses(blocksTree) : undefined;
  const cache = new Map<string, StateSchema>();
  return field => {
    const className = extractBlockClassName(field, field.childForFieldName("type") ?? undefined, helperClasses);
    if (!className) return undefined;
    const internal = sources.internalName(className);
    if (!internal) return undefined;
    let schema = cache.get(internal);
    if (!schema) {
      schema = parseStateSchema(sources, internal);
      cache.set(internal, schema);
    }
    return schema;
  };
}

export function collectDynamicBlockMethods(tree: Parser.Tree): Map<string, DynamicBlockMethod[]> {
  const definitions = new Map<string, DynamicBlockMethod[]>();
  for (const method of tree.rootNode.descendantsOfType("method_declaration")) {
    const name = method.childForFieldName("name")?.text;
    const type = method.childForFieldName("type");
    const typeName = type ? typeBaseName(type) : "";
    const body = method.childForFieldName("body");
    if (!name || !body) continue;

    const parameters =
      method.childForFieldName("parameters")?.namedChildren.map(p => p.childForFieldName("name")?.text ?? "") ?? [];

    if (typeName === "Properties") {
      const returned = body.descendantsOfType("return_statement")[0]?.namedChildren[0];
      // Helpers like wallVariant build a local Properties and return it.
      // shortcut: only the initializer is read, so properties added by later reassignments are missed.
      const initializer =
        returned?.type === "identifier"
          ? body
              .descendantsOfType("variable_declarator")
              .find(d => d.childForFieldName("name")?.text === returned.text)
              ?.childForFieldName("value")
          : returned;
      if (initializer?.type === "method_invocation") {
        const list = definitions.get(name) ?? [];
        list.push({ name, parameters, propertiesNode: initializer });
        definitions.set(name, list);
      }
    } else if (typeName === "Block" && name !== "register") {
      const call = body.descendantsOfType("return_statement")[0]?.namedChildren[0];
      if (call?.type !== "method_invocation" || call.childForFieldName("name")?.text !== "register") continue;
      for (const arg of call.childForFieldName("arguments")?.namedChildren ?? []) {
        if (arg.type === "method_invocation" && arg.text.includes("Properties.")) {
          const list = definitions.get(name) ?? [];
          list.push({ name, parameters, propertiesNode: arg });
          definitions.set(name, list);
        }
      }
    }
  }
  return definitions;
}

/** Maps helper methods that return a registered block to the block class they create. */
export function collectBlockHelperClasses(tree: Parser.Tree): Map<string, string> {
  const helpers = new Map<string, string>();
  for (const method of tree.rootNode.descendantsOfType("method_declaration")) {
    const name = method.childForFieldName("name")?.text;
    const type = method.childForFieldName("type");
    if (!name || name === "register" || !type || typeBaseName(type) !== "Block") continue;
    const body = method.childForFieldName("body");
    const call = body?.descendantsOfType("return_statement")[0]?.namedChildren[0];
    if (call?.type !== "method_invocation" || call.childForFieldName("name")?.text !== "register") continue;
    const args = getMethodArguments(call);
    const className = classFromFactory(args[1]);
    if (className) helpers.set(name, className);
  }
  return helpers;
}

export function extractBlockClassName(
  field: Parser.SyntaxNode,
  type: Parser.SyntaxNode | undefined,
  helpers?: Map<string, string>,
): string | null {
  const declarator = field.namedChildren.find(c => c.type === "variable_declarator");
  const value = declarator?.childForFieldName("value");
  if (!value || value.type !== "method_invocation") return null;

  const typeName = type ? typeBaseName(type) : undefined;
  const methodName = value.childForFieldName("name")?.text;
  const args = getMethodArguments(value);
  const helperClass = methodName ? helpers?.get(methodName) : undefined;
  if (helperClass) return helperClass;

  if (typeName === "Block" && methodName === "register") {
    if (args.length === 2) return "Block";
    if (args.length >= 3) return classFromFactory(args[1]);
  }

  if (typeName === "ColorCollection") {
    if (methodName === "zipMap") {
      const lambda = args[2];
      const invocation = lambda
        ?.descendantsOfType("method_invocation")
        .find(i => helpers?.has(i.childForFieldName("name")?.text ?? ""));
      const helper = invocation?.childForFieldName("name")?.text;
      return helper ? (helpers?.get(helper) ?? null) : null;
    }
    return classFromFactory(args[2]);
  }

  if (typeName === "WeatheringCopperCollection") {
    return classFromFactory(args[2]);
  }

  return null;
}

function classFromFactory(factory: Parser.SyntaxNode | undefined): string | null {
  if (!factory) return null;
  if (factory.type === "method_reference") {
    const target = factory.namedChildren[0];
    if (!target) return null;
    return target.type === "field_access" ? (target.childForFieldName("field")?.text ?? null) : typeBaseName(target);
  }
  if (factory.type === "lambda_expression") {
    const creation = factory.descendantsOfType("object_creation_expression")[0];
    const type = creation?.childForFieldName("type");
    return type ? typeBaseName(type) : null;
  }
  return null;
}

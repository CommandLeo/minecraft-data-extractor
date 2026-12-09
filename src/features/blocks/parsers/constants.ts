import type Parser from "tree-sitter";

import { getFieldDeclarators, getMethodArguments, parseJavaSource } from "#core/java";

export interface ConstantResolver {
  /** Resolves an expression such as `NoteBlock.DEFAULT_INSTRUMENT` or `BlockSoundSets.WOOD`. */
  resolve(node: Parser.SyntaxNode | null | undefined): string | null;
  /** Resolves `Class.FIELD`, following aliases and enum constants. */
  resolveField(className: string | null | undefined, field: string | null | undefined): string | null;
  /** Returns the field's initializer, following aliases to another field. */
  fieldNode(className: string | null | undefined, field: string | null | undefined): Parser.SyntaxNode | null;
}

interface ClassConstants {
  fields: Map<string, Parser.SyntaxNode>;
  enums: Map<string, string>;
}

/**
 * Resolves static constants from decompiled classes. Enum constants use their
 * constructor's string (the serialized name); aliases are followed recursively.
 */
export function createConstantResolver(sources: Record<string, string | undefined>): ConstantResolver {
  const classes = new Map<string, ClassConstants>();

  for (const [className, source] of Object.entries(sources)) {
    if (!source) continue;
    const tree = parseJavaSource(source);
    const fields = new Map<string, Parser.SyntaxNode>();
    const enums = new Map<string, string>();

    for (const { name, value } of getFieldDeclarators(tree)) {
      fields.set(name, value);
    }

    for (const declaration of tree.rootNode.descendantsOfType("enum_declaration")) {
      for (const constant of declaration.descendantsOfType("enum_constant")) {
        const name = constant.childForFieldName("name")?.text;
        if (!name) continue;
        const first = constant.childForFieldName("arguments")?.namedChildren[0];
        enums.set(name, stringLiteral(first) ?? name.toLowerCase());
      }
    }

    classes.set(className, { fields, enums });
  }

  const resolveField = (
    className: string | null | undefined,
    field: string | null | undefined,
    seen = new Set<string>(),
  ): string | null => {
    if (!className || !field) return null;
    const key = `${className}.${field}`;
    if (seen.has(key)) return null;
    seen.add(key);

    const constants = classes.get(className);
    if (!constants) return null;
    const enumValue = constants.enums.get(field);
    if (enumValue !== undefined) return enumValue;

    const initializer = constants.fields.get(field);
    if (!initializer) return field.toLowerCase();
    // Fall back to the field name only when the initializer carries no string.
    return resolveNode(initializer, className, seen) ?? field.toLowerCase();
  };

  const resolveNode = (
    node: Parser.SyntaxNode | null | undefined,
    currentClass: string | undefined,
    seen = new Set<string>(),
  ): string | null => {
    if (!node) return null;
    if (node.type === "string_literal") return stringLiteral(node);
    if (node.type === "parenthesized_expression") {
      return resolveNode(node.namedChildren[0], currentClass, seen);
    }
    if (node.type === "identifier") {
      return currentClass ? resolveField(currentClass, node.text, seen) : null;
    }
    if (node.type === "field_access") {
      const object = node.childForFieldName("object")?.text;
      const field = node.childForFieldName("field")?.text;
      if (!field) return null;
      if (object && classes.has(object)) return resolveField(object, field, seen);
      if (currentClass && (object === currentClass || object === "this")) {
        return resolveField(currentClass, field, seen);
      }
      return null;
    }
    if (node.type === "method_invocation") {
      if (node.childForFieldName("name")?.text === "key") {
        return stringLiteral(getMethodArguments(node)[0]);
      }
      return null;
    }
    return null;
  };

  const fieldNode = (
    className: string | null | undefined,
    field: string | null | undefined,
    seen = new Set<string>(),
  ): Parser.SyntaxNode | null => {
    if (!className || !field) return null;
    const key = `${className}.${field}`;
    if (seen.has(key)) return null;
    seen.add(key);
    const initializer = classes.get(className)?.fields.get(field);
    if (!initializer) return null;
    const object = initializer.type === "field_access" ? initializer.childForFieldName("object")?.text : undefined;
    const target = initializer.type === "field_access" ? initializer.childForFieldName("field")?.text : undefined;
    if (object && target && classes.has(object)) return fieldNode(object, target, seen);
    return initializer;
  };

  return {
    resolve: node => resolveNode(node, undefined),
    resolveField: (className, field) => resolveField(className, field),
    fieldNode: (className, field) => fieldNode(className, field),
  };
}

function stringLiteral(node: Parser.SyntaxNode | null | undefined): string | null {
  if (!node || node.type !== "string_literal") return null;
  return node.text.slice(1, -1);
}

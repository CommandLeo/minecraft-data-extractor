import type Parser from "tree-sitter";

import {
  findMethodDeclaration,
  getFieldDeclarators,
  getMethodArguments,
  getNumberLiteral,
  parseJavaSource,
  typeBaseName,
} from "#core/java";

interface AttributeAdd {
  attribute: string;
  value: number | null;
}

export interface AttributeFactory {
  /** Class the chain starts from, or null for an unqualified call in the same class. */
  baseObject: string | null;
  baseName: string;
  adds: AttributeAdd[];
}

/** Reads the default value of every `RangedAttribute` field in Attributes.java. */
export function parseAttributeDefaults(source: string): Map<string, number> {
  const tree = parseJavaSource(source);
  const defaults = new Map<string, number>();

  for (const { name, value } of getFieldDeclarators(tree)) {
    const creation = value.descendantsOfType("object_creation_expression")[0];
    if (!creation) continue;
    const type = creation.childForFieldName("type");
    if (!type || typeBaseName(type) !== "RangedAttribute") continue;
    const defaultValue = getNumberLiteral(getMethodArguments(creation)[1]);
    if (defaultValue !== null) defaults.set(name, defaultValue);
  }

  return defaults;
}

/** Parses the `Class.createAttributes().add(Attributes.X, value)` chain in a static factory. */
export function parseAttributeFactory(source: string, methodName: string): AttributeFactory | null {
  const tree = parseJavaSource(source);
  const method = findMethodDeclaration(tree, methodName);
  const body = method?.childForFieldName("body");
  const expression = body?.descendantsOfType("return_statement")[0]?.namedChildren[0];
  if (!expression) return null;

  const adds: AttributeAdd[] = [];
  let baseObject: string | null = null;
  let baseName = "";
  let node: Parser.SyntaxNode | null | undefined = expression;

  while (node?.type === "method_invocation") {
    const name = node.childForFieldName("name")?.text ?? "";
    const object = node.childForFieldName("object");

    if (name === "add") {
      const args = getMethodArguments(node);
      const attribute = attributeName(args[0]);
      if (attribute) adds.push({ attribute, value: args[1] ? getNumberLiteral(args[1]) : null });
      node = object;
      continue;
    }

    if (name === "build") {
      node = object;
      continue;
    }

    baseObject = object?.text ?? null;
    baseName = name;
    break;
  }

  // The chain is walked from the outermost add inwards, so apply the base adds first.
  adds.reverse();
  return { baseObject, baseName, adds };
}

function attributeName(node: Parser.SyntaxNode | null | undefined): string | null {
  if (!node) return null;
  const access = node.type === "field_access" ? node : node.descendantsOfType("field_access")[0];
  if (access?.childForFieldName("object")?.text !== "Attributes") return null;
  return access.childForFieldName("field")?.text ?? null;
}

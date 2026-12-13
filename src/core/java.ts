import Parser from "tree-sitter";
import Java from "tree-sitter-java";

let parser: Parser | null = null;

export function getJavaParser(): Parser {
  parser ??= new Parser();
  parser.setLanguage(Java);
  return parser;
}

export function getNumberLiteral(node: Parser.SyntaxNode | null | undefined): number | null {
  if (!node) return null;

  switch (node.type) {
    case "decimal_integer_literal":
      return Number(nodeText(node).replace(/_/g, "").replace(/l$/i, ""));
    case "hex_integer_literal":
      return parseInt(nodeText(node).replace(/_/g, "").replace(/l$/i, "").slice(2), 16);
    case "binary_integer_literal":
      return parseInt(nodeText(node).replace(/_/g, "").replace(/l$/i, "").slice(2), 2);
    case "octal_integer_literal":
      return parseInt(nodeText(node).replace(/_/g, "").replace(/l$/i, ""), 8);
    case "decimal_floating_point_literal":
      return Number(nodeText(node).replace(/_/g, "").replace(/[fd]$/i, ""));
    case "unary_expression": {
      const op = node.child(0)?.text;
      const operand = getNumberLiteral(node.child(1));
      if (operand === null) return null;
      if (op === "-") return -operand;
      if (op === "+") return operand;
      if (op === "~") return ~operand;
      return null;
    }
    default:
      return null;
  }
}

/** Evaluates integer arithmetic and casts from a tree-sitter Java expression. */
export function evaluateIntExpression(
  node: Parser.SyntaxNode | null | undefined,
  variables: ReadonlyMap<string, number> = new Map(),
): number | null {
  return evaluateNumberExpression(node, { variables, integerDivision: true });
}

export interface EvaluateNumberOptions {
  variables?: ReadonlyMap<string, number>;
  /** Use Java integer division instead of exact float division. */
  integerDivision?: boolean;
  /** Resolves a method invocation such as `getWidth()` or `applyAsInt(bound)`. */
  resolveCall?: (node: Parser.SyntaxNode) => number | null;
}

/** Evaluates numeric arithmetic, casts and resolved method calls from a Java expression. */
export function evaluateNumberExpression(
  node: Parser.SyntaxNode | null | undefined,
  { variables = new Map(), integerDivision = false, resolveCall }: EvaluateNumberOptions = {},
): number | null {
  if (!node) return null;
  const literal = getNumberLiteral(node);
  if (literal !== null) return literal;

  switch (node.type) {
    case "identifier":
      return variables.get(nodeText(node)) ?? null;
    case "parenthesized_expression":
      return evaluateNumberExpression(node.namedChildren[0], { variables, integerDivision, resolveCall });
    case "cast_expression":
      return evaluateNumberExpression(node.childForFieldName("value"), { variables, integerDivision, resolveCall });
    case "unary_expression": {
      const op = node.child(0)?.text;
      const operand = evaluateNumberExpression(node.child(1), { variables, integerDivision, resolveCall });
      if (operand === null) return null;
      switch (op) {
        case "-":
          return -operand;
        case "+":
          return operand;
        case "~":
          return ~operand;
        default:
          return null;
      }
    }
    case "binary_expression": {
      const left = evaluateNumberExpression(node.childForFieldName("left"), {
        variables,
        integerDivision,
        resolveCall,
      });
      const right = evaluateNumberExpression(node.childForFieldName("right"), {
        variables,
        integerDivision,
        resolveCall,
      });
      if (left === null || right === null) return null;
      return applyBinaryOperator(node.child(1)?.text ?? "", left, right, integerDivision);
    }
    case "method_invocation":
      return resolveCall?.(node) ?? null;
    default:
      return null;
  }
}

/** Applies a Java binary operator; null for an unknown operator or division by zero. */
export function applyBinaryOperator(
  operator: string,
  left: number,
  right: number,
  integerDivision = false,
): number | null {
  switch (operator) {
    case "*":
      return left * right;
    case "/":
      return right === 0 ? null : integerDivision ? Math.trunc(left / right) : left / right;
    case "%":
      return right === 0 ? null : left % right;
    case "+":
      return left + right;
    case "-":
      return left - right;
    case "<<":
      return left << right;
    case ">>":
      return left >> right;
    case ">>>":
      return left >>> right;
    case "&":
      return left & right;
    case "|":
      return left | right;
    case "^":
      return left ^ right;
    default:
      return null;
  }
}

const treeBySource = new Map<string, Parser.Tree>();
const MAX_CACHED_TREES = 2048;
const argumentsByNode = new WeakMap<Parser.SyntaxNode, Parser.SyntaxNode[]>();

/** Parses each distinct source once; trees are immutable and reused across modules. */
export function parseJavaSource(source: string): Parser.Tree {
  const cached = treeBySource.get(source);
  if (cached) return cached;
  const tree = getJavaParser().parse(source);
  // A long-lived process extracts several versions; keep the newest trees and drop old ones.
  if (treeBySource.size >= MAX_CACHED_TREES) {
    const oldest = treeBySource.keys().next().value;
    if (oldest !== undefined) treeBySource.delete(oldest);
  }
  treeBySource.set(source, tree);
  return tree;
}

/** Releases the process-wide parse dedupe after one extraction. */
export function clearParseCache(): void {
  treeBySource.clear();
}

export function getMethodArguments(node: Parser.SyntaxNode): Parser.SyntaxNode[] {
  const cached = argumentsByNode.get(node);
  if (cached) return cached;
  const argsNode = node.childForFieldName("arguments");
  const args = argsNode ? argsNode.namedChildren : [];
  argumentsByNode.set(node, args);
  return args;
}

/** Left, right and operator of a `binary_expression`, or null if incomplete. */
export function getBinaryOperands(
  node: Parser.SyntaxNode,
): { left: Parser.SyntaxNode; right: Parser.SyntaxNode; operator: string } | null {
  if (node.type !== "binary_expression") return null;
  const left = node.childForFieldName("left");
  const right = node.childForFieldName("right");
  const operator = node.child(1)?.text;
  return left && right && operator ? { left, right, operator } : null;
}

/** The value of a cast or the operand of a unary expression. */
export function getInnerExpression(node: Parser.SyntaxNode): Parser.SyntaxNode | null {
  return nodeField(node, "value") ?? nodeField(node, "operand") ?? nodeChildren(node)[0] ?? null;
}

/** Strips parentheses and casts around an expression. */
export function unwrapExpression(node: Parser.SyntaxNode): Parser.SyntaxNode {
  let current = node;
  while (current.type === "parenthesized_expression" || current.type === "cast_expression") {
    const inner = getInnerExpression(current);
    if (!inner || inner === current) break;
    current = inner;
  }
  return current;
}

export function getFieldAccess(node: Parser.SyntaxNode | null | undefined): { object: string; field: string } | null {
  if (!node || node.type !== "field_access") return null;
  return {
    object: nodeFieldText(node, "object") ?? "",
    field: nodeFieldText(node, "field") ?? "",
  };
}

/** Field name of a `field_access` (including `this.foo`), or the node's own text. */
export function fieldName(node: Parser.SyntaxNode): string {
  return getFieldAccess(node)?.field ?? nodeText(node);
}

/** Value of a string literal node without its quotes. */
export function stringValue(node: Parser.SyntaxNode | null | undefined): string | null {
  if (node?.type !== "string_literal") return null;
  return nodeText(node).slice(1, -1);
}

export function findFieldAccess(
  node: Parser.SyntaxNode | null | undefined,
  objectNames: string | string[],
): { object: string; field: string } | null {
  if (!node) return null;
  const targets = Array.isArray(objectNames) ? objectNames : [objectNames];
  const direct = getFieldAccess(node);
  if (direct && targets.includes(direct.object)) return direct;
  for (const acc of node.descendantsOfType("field_access")) {
    const obj = nodeFieldText(acc, "object");
    if (obj && targets.includes(obj)) {
      return { object: obj, field: nodeFieldText(acc, "field") ?? "" };
    }
  }
  return null;
}

export function resolveArg(
  arg: Parser.SyntaxNode | null | undefined,
  paramBinding?: Map<string, Parser.SyntaxNode>,
): Parser.SyntaxNode | null | undefined {
  if (!arg) return arg;
  if (arg.type === "identifier" && paramBinding?.has(arg.text)) {
    return paramBinding.get(arg.text);
  }
  return arg;
}

export function fieldAccessOrText(node: Parser.SyntaxNode | null | undefined): string | null {
  if (!node) return null;
  const found = node.descendantsOfType("field_access").pop();
  const field = getFieldAccess(node)?.field ?? (found ? (found.childForFieldName("field")?.text ?? "") : "");
  if (field) return field.toLowerCase();
  const text = (node.descendantsOfType("identifier").pop()?.text ?? node.text).toLowerCase();
  return text && !text.includes("->") ? text : null;
}

/** Java `static final` constant naming (`SCREAMING_SNAKE_CASE`). */
export function isConstantName(name: string): boolean {
  return /^[A-Z][A-Z0-9_]*$/.test(name);
}

/** Simple outer type name: `net.minecraft.Block` -> `Block`, `Outer.Inner<T>` -> `Inner`. */
export function typeBaseName(node: Parser.SyntaxNode): string {
  if (node.type === "generic_type" || node.type === "array_type") {
    const inner = nodeChildren(node).find(child => child.type !== "type_arguments" && child.type !== "dimensions");
    return inner ? typeBaseName(inner) : nodeText(node);
  }
  if (node.type === "scoped_type_identifier") {
    const children = nodeChildren(node);
    const last = children[children.length - 1];
    return last ? nodeText(last) : nodeText(node);
  }
  return nodeText(node);
}

/** Generic argument type nodes of a type: `EntityType<Cow>` -> `[Cow]`. */
export function typeArguments(node: Parser.SyntaxNode): Parser.SyntaxNode[] {
  const args = nodeChildren(node).find(child => child.type === "type_arguments");
  return args ? nodeChildren(args) : [];
}

interface VariableDeclarator {
  name: string;
  value: Parser.SyntaxNode;
}

/** Returns the name and initializer of a field declaration's first declarator. */
export function getVariableDeclarator(node: Parser.SyntaxNode): VariableDeclarator | null {
  const declarator = nodeChildren(node).find(child => child.type === "variable_declarator");
  const name = declarator ? nodeFieldText(declarator, "name") : null;
  const value = declarator ? nodeField(declarator, "value") : null;
  return name && value ? { name, value } : null;
}

const fieldDeclaratorsCache = new WeakMap<Parser.Tree, { plain?: VariableDeclarator[]; all?: VariableDeclarator[] }>();

/** All initialized `field_declaration` (and optionally `constant_declaration`) entries in a tree. */
export function getFieldDeclarators(tree: Parser.Tree, includeConstants = false): VariableDeclarator[] {
  let cached = fieldDeclaratorsCache.get(tree);
  if (!cached) {
    cached = {};
    fieldDeclaratorsCache.set(tree, cached);
  }
  const hit = includeConstants ? cached.all : cached.plain;
  if (hit) return hit;
  const declarations = includeConstants
    ? [
        ...tree.rootNode.descendantsOfType("field_declaration"),
        ...tree.rootNode.descendantsOfType("constant_declaration"),
      ]
    : tree.rootNode.descendantsOfType("field_declaration");
  const result: VariableDeclarator[] = [];
  for (const declaration of declarations) {
    const declarator = getVariableDeclarator(declaration);
    if (declarator) result.push(declarator);
  }
  if (includeConstants) cached.all = result;
  else cached.plain = result;
  return result;
}

const methodDeclarationCache = new WeakMap<Parser.Tree, Map<string, Parser.SyntaxNode>>();

const fieldByNode = new WeakMap<Parser.SyntaxNode, Map<string, Parser.SyntaxNode | null>>();
const childrenByNode = new WeakMap<Parser.SyntaxNode, Parser.SyntaxNode[]>();

/** Cached `childForFieldName`; hot evaluator loops read the same fields repeatedly. */
export function nodeField(node: Parser.SyntaxNode, name: string): Parser.SyntaxNode | null {
  let byName = fieldByNode.get(node);
  if (!byName) {
    byName = new Map();
    fieldByNode.set(node, byName);
  }
  if (byName.has(name)) return byName.get(name) ?? null;
  const child = node.childForFieldName(name);
  byName.set(name, child);
  return child;
}

const textByNode = new WeakMap<Parser.SyntaxNode, string>();

/** Cached node source text; `getTextFromString` is a native call per access. */
export function nodeText(node: Parser.SyntaxNode): string {
  const cached = textByNode.get(node);
  if (cached !== undefined) return cached;
  const text = node.text;
  textByNode.set(node, text);
  return text;
}

/** Cached text of a named field, or null when the field is absent. */
export function nodeFieldText(node: Parser.SyntaxNode, name: string): string | null {
  const child = nodeField(node, name);
  return child ? nodeText(child) : null;
}

/** Cached `namedChildren`; the binding allocates the array on every access. */
export function nodeChildren(node: Parser.SyntaxNode): Parser.SyntaxNode[] {
  const cached = childrenByNode.get(node);
  if (cached) return cached;
  const children = node.namedChildren;
  childrenByNode.set(node, children);
  return children;
}

/** Parameter names of a method or constructor declaration. */
export function parameterNames(node: Parser.SyntaxNode): string[] {
  const parameters = nodeField(node, "parameters");
  if (!parameters) return [];
  return nodeChildren(parameters).map(parameter => {
    const named = nodeFieldText(parameter, "name");
    if (named !== null) return named;
    const identifier = nodeChildren(parameter).find(child => child.type === "identifier");
    return identifier ? nodeText(identifier) : "";
  });
}

function methodDeclarations(tree: Parser.Tree): Map<string, Parser.SyntaxNode> {
  let byName = methodDeclarationCache.get(tree);
  if (!byName) {
    byName = new Map();
    for (const method of tree.rootNode.descendantsOfType("method_declaration")) {
      const name = method.childForFieldName("name")?.text;
      if (name && !byName.has(name)) byName.set(name, method);
    }
    methodDeclarationCache.set(tree, byName);
  }
  return byName;
}

export function findMethodDeclaration(tree: Parser.Tree | null | undefined, name: string): Parser.SyntaxNode | null {
  if (!tree) return null;
  return methodDeclarations(tree).get(name) ?? null;
}

/** The `this(...)` call of a short (single-parameter) constructor, used for defaults. */
export function shortConstructorInvocation(tree: Parser.Tree | null | undefined): Parser.SyntaxNode | null {
  if (!tree) return null;
  for (const constructor of tree.rootNode.descendantsOfType("constructor_declaration")) {
    if (constructor.childForFieldName("parameters")?.namedChildren.length !== 1) continue;
    const call = constructor.descendantsOfType("explicit_constructor_invocation")[0];
    if (call) return call;
  }
  return null;
}

/** Body of the first method with one of the given names. */
export function findMethodBody(
  tree: Parser.Tree | null | undefined,
  names: string | string[],
): Parser.SyntaxNode | null {
  const targets = Array.isArray(names) ? names : [names];
  if (!tree) return null;
  for (const [name, method] of methodDeclarations(tree)) {
    if (targets.includes(name)) return method.childForFieldName("body") ?? null;
  }
  return null;
}

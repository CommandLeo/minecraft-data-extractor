import type Parser from "tree-sitter";

import { getMethodArguments, getNumberLiteral } from "#core/java";
import type { RedstoneReaction } from "#types/block";

/** Reads a neighbour signal; every redstone reaction starts with one of these. */
const SIGNAL_METHODS = new Set([
  "hasNeighborSignal",
  "getBestNeighborSignal",
  "getNeighborSignal",
  "hasSignal",
  "getSignal",
  "getInputSignal",
  "getBlockSignal",
]);

const MAX_DEPTH = 8;

interface MethodDeclaration {
  node: Parser.SyntaxNode;
  parameters: Parser.SyntaxNode[];
  types: (string | null)[];
}

interface ClassInfo {
  name: string;
  superClass: string | null;
  methods: Map<string, MethodDeclaration[]>;
  fields: Map<string, string>;
}

class Evidence {
  signal = false;
  shape = false;
  full = false;
  blockEvent = false;
  schedulesTick = false;
  removesBlock = false;
  writesState = false;
}

/**
 * Classifies how a block reacts to a neighbour redstone signal by following `neighborChanged`
 * and the methods it reaches. Update flags come from `Level.setBlock`: bit 1 is the neighbour
 * block update, bit 16 suppresses the shape update.
 */
export class RedstoneReactionAnalyzer {
  private readonly trees: ReadonlyMap<string, Parser.Tree>;
  private readonly infos = new Map<string, ClassInfo | null>();
  private readonly results = new Map<string, RedstoneReaction>();
  private readonly descendantCache = new Map<string, string[]>();

  constructor(trees: ReadonlyMap<string, Parser.Tree>) {
    this.trees = trees;
  }

  analyze(className: string | null): RedstoneReaction {
    if (!className) return "none";
    const cached = this.results.get(className);
    if (cached) return cached;

    const evidence = new Evidence();
    this.visit(className, "neighborChanged", null, 0, new Set(), evidence);

    const reaction = this.classify(className, evidence);
    this.results.set(className, reaction);
    return reaction;
  }

  private classify(className: string, evidence: Evidence): RedstoneReaction {
    if (!evidence.signal) return "none";
    if (evidence.full) return "full";
    if (evidence.shape) return "shape";
    // Pistons mutate blocks through blockEvent; the final extended state is written with flag 67.
    if (evidence.blockEvent) return "full";
    if (evidence.schedulesTick) {
      const tick = new Evidence();
      this.visit(className, "tick", null, 0, new Set(), tick);
      if (tick.writesState) return "scheduled";
    }
    // Removal also writes the state with flag 3. Checked last because support checks remove the
    // block without being the redstone reaction.
    if (evidence.removesBlock) return "full";
    return "block_entity";
  }

  private visit(
    dynamic: string,
    method: string,
    argTypes: (string | null)[] | null,
    depth: number,
    visited: Set<string>,
    evidence: Evidence,
  ): void {
    if (depth > MAX_DEPTH) return;
    const resolved = this.resolve(dynamic, method, argTypes);
    if (!resolved) return;
    const { owner, declaration } = resolved;
    const key = `${owner.name}#${method}/${declaration.parameters.length}`;
    if (visited.has(key)) return;
    visited.add(key);

    const body = declaration.node.childForFieldName("body");
    if (!body) return;

    const parameterTypes = new Map<string, string>();
    declaration.parameters.forEach((parameter, index) => {
      const name = parameter.childForFieldName("name")?.text;
      const type = declaration.types[index];
      if (name && type) parameterTypes.set(name, type);
    });

    const calls: { receivers: string[]; method: string; argTypes: (string | null)[] }[] = [];
    const scan = (node: Parser.SyntaxNode): void => {
      if (node.type === "method_invocation") {
        const name = node.childForFieldName("name")?.text;
        if (name) this.recordCall(owner, dynamic, node, name, parameterTypes, evidence, calls);
      }
      for (const child of node.children) scan(child);
    };
    scan(body);

    for (const call of calls) {
      for (const receiver of call.receivers) {
        this.visit(receiver, call.method, call.argTypes, depth + 1, visited, evidence);
      }
    }
  }

  private recordCall(
    owner: ClassInfo,
    dynamic: string,
    node: Parser.SyntaxNode,
    name: string,
    parameterTypes: ReadonlyMap<string, string>,
    evidence: Evidence,
    calls: { receivers: string[]; method: string; argTypes: (string | null)[] }[],
  ): void {
    if (SIGNAL_METHODS.has(name)) evidence.signal = true;
    if (name === "scheduleTick") evidence.schedulesTick = true;
    if (name === "blockEvent") evidence.blockEvent = true;
    if (name === "setBlockAndUpdate") {
      evidence.full = true;
      evidence.writesState = true;
    }
    if (name === "removeBlock") {
      evidence.removesBlock = true;
      evidence.writesState = true;
    }

    const args = getMethodArguments(node);
    if (name === "setBlock") {
      evidence.writesState = true;
      const flag = args[2] ? getNumberLiteral(args[2]) : null;
      if (flag !== null) {
        if ((flag & 1) !== 0) evidence.full = true;
        else if ((flag & 16) === 0) evidence.shape = true;
      }
    }

    const receivers = this.receivers(owner, dynamic, node.childForFieldName("object"));
    if (receivers.length === 0) return;
    calls.push({
      receivers,
      method: name,
      argTypes: args.map(arg => (arg.type === "identifier" ? (parameterTypes.get(arg.text) ?? null) : null)),
    });
  }

  private receivers(owner: ClassInfo, dynamic: string, object: Parser.SyntaxNode | null): string[] {
    if (!object) return [dynamic];
    if (object.type === "this" || object.type === "super") return [dynamic];
    if (object.type === "object_creation_expression") {
      const type = object.childForFieldName("type")?.text;
      return type ? [simpleType(type)] : [];
    }
    if (object.type !== "identifier" && object.type !== "field_access") return [];

    const text = object.text;
    const fieldName = text.startsWith("this.") ? text.slice("this.".length) : text;
    const type = this.fieldType(owner, fieldName);
    return type ? [type, ...this.descendants(type)] : [];
  }

  private fieldType(owner: ClassInfo, name: string): string | null {
    for (const className of this.chain(owner.name)) {
      const type = this.info(className)?.fields.get(name);
      if (type) return type;
    }
    return null;
  }

  private descendants(type: string): string[] {
    const cached = this.descendantCache.get(type);
    if (cached) return cached;
    const result: string[] = [];
    for (const name of this.trees.keys()) {
      if (name === type) continue;
      if (this.chain(name).includes(type)) result.push(name);
    }
    this.descendantCache.set(type, result);
    return result;
  }

  private resolve(
    dynamic: string,
    method: string,
    argTypes: (string | null)[] | null,
  ): { owner: ClassInfo; declaration: MethodDeclaration } | null {
    for (const className of this.chain(dynamic)) {
      const owner = this.info(className);
      const declarations = owner?.methods.get(method);
      if (!owner || !declarations) continue;
      const declaration = this.pickOverload(declarations, argTypes);
      if (declaration) return { owner, declaration };
    }
    return null;
  }

  private pickOverload(
    declarations: MethodDeclaration[],
    argTypes: (string | null)[] | null,
  ): MethodDeclaration | null {
    if (!argTypes) return declarations[0] ?? null;
    const sameArity = declarations.filter(declaration => declaration.types.length === argTypes.length);
    return (
      sameArity.find(declaration =>
        declaration.types.every((type, index) => !type || !argTypes[index] || type === argTypes[index]),
      ) ??
      sameArity[0] ??
      null
    );
  }

  private chain(className: string): string[] {
    const result: string[] = [];
    const seen = new Set<string>();
    let current: string | null = className;
    while (current && !seen.has(current)) {
      seen.add(current);
      const info = this.info(current);
      if (!info) break;
      result.push(current);
      current = info.superClass;
    }
    return result;
  }

  private info(name: string): ClassInfo | null {
    const cached = this.infos.get(name);
    if (cached !== undefined) return cached;
    const tree = this.trees.get(name);
    const info = tree ? readClassInfo(tree) : null;
    this.infos.set(name, info);
    return info;
  }
}

function readClassInfo(tree: Parser.Tree): ClassInfo | null {
  const declaration = tree.rootNode.namedChildren.find(node => node.type === "class_declaration");
  if (!declaration) return null;
  const name = declaration.childForFieldName("name")?.text;
  if (!name) return null;
  const superClass = declaration
    .childForFieldName("superclass")
    ?.text.replace(/^extends\s+/, "")
    .split(".")
    .pop();

  const methods = new Map<string, MethodDeclaration[]>();
  const fields = new Map<string, string>();
  const body = declaration.childForFieldName("body");
  for (const member of body?.namedChildren ?? []) {
    if (member.type === "method_declaration") {
      const methodName = member.childForFieldName("name")?.text;
      if (!methodName) continue;
      const parameters = member.childForFieldName("parameters")?.namedChildren ?? [];
      const declarationEntry: MethodDeclaration = {
        node: member,
        parameters,
        types: parameters.map(parameter => {
          const type = parameter.childForFieldName("type")?.text;
          return type ? simpleType(type) : null;
        }),
      };
      const list = methods.get(methodName) ?? [];
      list.push(declarationEntry);
      methods.set(methodName, list);
    } else if (member.type === "field_declaration") {
      const type = member.childForFieldName("type")?.text;
      if (!type) continue;
      for (const declarator of member.namedChildren) {
        if (declarator.type !== "variable_declarator") continue;
        const fieldName = declarator.childForFieldName("name")?.text;
        if (fieldName) fields.set(fieldName, simpleType(type));
      }
    }
  }
  return { name, superClass: superClass ?? null, methods, fields };
}

function simpleType(text: string): string {
  return (
    text
      .replace(/<[\s\S]*$/, "")
      .replace(/\[\]/g, "")
      .split(".")
      .pop()
      ?.trim() ?? text
  );
}

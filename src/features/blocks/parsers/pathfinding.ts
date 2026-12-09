import {
  fieldName,
  findMethodDeclaration,
  getFieldAccess,
  getMethodArguments,
  getVariableDeclarator,
  parseJavaSource,
  shortConstructorInvocation,
  typeBaseName,
} from "#core/java";
import { HORIZONTAL_DIRECTIONS, canonicalStateValue } from "#features/blocks/shapes/directions";
import type { BlockStateValues, StateSchema } from "#features/blocks/shapes/state";
import type { ConditionalValue } from "#types/value";

export type PathfindableKind = "land" | "water" | "air";
export type FluidKind = "water" | "waterlogged" | "lava" | "none";

export function fluidAtState(
  kind: FluidKind,
  state: ReadonlyMap<string, string>,
  waterloggedProperty = "waterlogged",
): "water" | "lava" | "none" {
  switch (kind) {
    case "water":
      return "water";
    case "waterlogged":
      return state.get(waterloggedProperty) === "true" ? "water" : "none";
    case "lava":
      return "lava";
    default:
      return "none";
  }
}

export function taggedPathType(
  tags: ReadonlySet<string>,
  entries: ReadonlyArray<readonly [string, string]>,
): string | null {
  for (const [tag, type] of entries) {
    if (tags.has(tag)) return type;
  }
  return null;
}

/** Reads a class's `getFluidState` override; null when the class has no override. */
export function parseFluidKind(source: string | undefined): FluidKind | null {
  if (!source) return null;
  const method = findMethodDeclaration(parseJavaSource(source), "getFluidState");
  if (!method) return null;
  const body = method.childForFieldName("body")?.text ?? method.text;
  if (/Fluids\.LAVA/.test(body)) return "lava";
  if (/Fluids\.WATER/.test(body)) return /WATERLOGGED/.test(body) ? "waterlogged" : "water";
  return "none";
}

/** State field a waterlogged `getFluidState` reads, such as `WATERLOGGED`. */
export function parseFluidProperty(source: string | undefined): string | null {
  if (!source) return null;
  const method = findMethodDeclaration(parseJavaSource(source), "getFluidState");
  const call = method?.descendantsOfType("method_invocation").find(candidate => {
    return candidate.childForFieldName("name")?.text === "getValue";
  });
  const arg = call ? getMethodArguments(call)[0] : undefined;
  return arg ? fieldName(arg) : null;
}

/** PathType tags in enum order, e.g. `minecraft:pathfinding/open` -> `open`. */
export function parsePathTypeTags(
  source: string | undefined,
  tagIds: ReadonlyMap<string, string>,
): Array<[string, string]> {
  if (!source) return [];
  const tags: Array<[string, string]> = [];
  for (const constant of parseJavaSource(source).rootNode.descendantsOfType("enum_constant")) {
    const name = constant.childForFieldName("name")?.text;
    if (!name) continue;
    const access = constant.descendantsOfType("field_access").find(candidate => {
      return candidate.childForFieldName("object")?.text === "BlockTags";
    });
    const field = access?.childForFieldName("field")?.text;
    const tag = field ? tagIds.get(field) : undefined;
    if (tag) tags.push([tag, name.toLowerCase()]);
  }
  return tags;
}

/** Maps each Blocks.java field that creates a DoorBlock to its BlockSetType.canOpenByHand. */
export function parseDoorOpenByHand(
  blocksSource: string | undefined,
  blockSetTypeSource: string | undefined,
): Map<string, boolean> {
  const canOpen = new Map<string, boolean>();
  if (blockSetTypeSource) {
    const tree = parseJavaSource(blockSetTypeSource);
    const shortDefault = shortBlockSetTypeDefault(tree);
    for (const field of tree.rootNode.descendantsOfType("field_declaration")) {
      const type = field.childForFieldName("type");
      if (!type || typeBaseName(type) !== "BlockSetType") continue;
      const declarator = getVariableDeclarator(field);
      if (!declarator) continue;
      const creation = findCreation(declarator.value, "BlockSetType");
      if (!creation) continue;
      const args = getMethodArguments(creation);
      const arg = args[1];
      if (arg?.type === "true") canOpen.set(declarator.name, true);
      else if (arg?.type === "false") canOpen.set(declarator.name, false);
      else if (args.length <= 1 && shortDefault !== null) canOpen.set(declarator.name, shortDefault);
    }
  }

  const doors = new Map<string, boolean>();
  if (blocksSource) {
    const tree = parseJavaSource(blocksSource);
    for (const field of tree.rootNode.descendantsOfType("field_declaration")) {
      const declarator = getVariableDeclarator(field);
      if (!declarator) continue;
      const creation = findCreation(declarator.value, "DoorBlock");
      if (!creation) continue;
      const access = getFieldAccess(getMethodArguments(creation)[0]);
      if (access?.object !== "BlockSetType") continue;
      const value = canOpen.get(access.field);
      if (value !== undefined) doors.set(declarator.name, value);
    }
  }
  return doors;
}

/** canOpenByHand default from the short BlockSetType constructor's `this(...)` call. */
function shortBlockSetTypeDefault(tree: import("tree-sitter").Tree): boolean | null {
  const arg = shortConstructorInvocation(tree)?.childForFieldName("arguments")?.namedChildren[1];
  if (arg?.type === "true") return true;
  if (arg?.type === "false") return false;
  return null;
}

function findCreation(
  node: import("tree-sitter").SyntaxNode,
  typeName: string,
): import("tree-sitter").SyntaxNode | null {
  const creation = node.descendantsOfType("object_creation_expression").find(candidate => {
    const type = candidate.childForFieldName("type");
    return type !== null && typeBaseName(type) === typeName;
  });
  return creation ?? null;
}

/** Resolves a state-dependent field such as `fullCube` for one state. */
export function conditionValueAt<T>(
  value: ConditionalValue<T> | undefined,
  state: BlockStateValues,
  schema: StateSchema,
  fallback: T,
): T {
  let current = value;
  while (isConditionMap(current)) {
    let next: ConditionalValue<T> | undefined;
    for (const [key, child] of Object.entries(current)) {
      const separator = key.indexOf("=");
      if (separator < 0) continue;
      if (matchesCondition(key.slice(0, separator), key.slice(separator + 1), state, schema)) {
        next = child;
        break;
      }
    }
    if (next === undefined) return fallback;
    current = next;
  }
  return current === undefined ? fallback : current;
}

/** Adds every state property a condition map reads, ignoring context helpers. */
export function collectConditionNames(value: ConditionalValue<unknown> | undefined, names: Set<string>): void {
  if (!isConditionMap(value)) return;
  for (const [key, child] of Object.entries(value)) {
    const separator = key.indexOf("=");
    const name = separator < 0 ? key : key.slice(0, separator);
    if (name && name !== "context" && name !== "connections") names.add(name);
    collectConditionNames(child, names);
  }
}

function isConditionMap<T>(
  value: ConditionalValue<T> | undefined,
): value is { [condition: string]: ConditionalValue<T> } {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function matchesCondition(name: string, expected: string, state: BlockStateValues, schema: StateSchema): boolean {
  if (name === "context") return expected === "empty";
  if (name === "connections") return connectionCategory(state, schema) === expected;
  const value = state.values.get(name) ?? schema.defaults.get(name) ?? "";
  return canonicalStateValue(name, value) === expected;
}

/** The `connections` summary buildCollisionFields uses for shape flags. */
function connectionCategory(state: BlockStateValues, schema: StateSchema): string | undefined {
  const properties = HORIZONTAL_DIRECTIONS.map(side => schema.properties.find(property => property.name === side));
  if (properties.some(property => property === undefined)) return undefined;
  const connected = properties.map((property, index) => {
    const value = state.values.get(HORIZONTAL_DIRECTIONS[index]!) ?? "";
    return property!.kind === "boolean" ? value === "true" : value !== "none";
  });
  const count = connected.filter(Boolean).length;
  const opposite = (connected[0] && connected[2]) || (connected[1] && connected[3]);
  return count === 0 ? "none" : opposite || count >= 3 ? "opposite" : "single";
}

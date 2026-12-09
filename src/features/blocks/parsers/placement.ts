import type Parser from "tree-sitter";

import {
  getBinaryOperands,
  getInnerExpression,
  getMethodArguments,
  getNumberLiteral,
  getVariableDeclarator,
  parameterNames,
  parseJavaSource,
  stringValue,
  unwrapExpression,
} from "#core/java";
import { buildConditionalMap, collapseEquivalentValues } from "#features/blocks/shapes/conditions";
import { canonicalStateValue } from "#features/blocks/shapes/directions";
import { getCachedSchema, type ClassSources, type StateSchema } from "#features/blocks/shapes/state";
import type { PlacementConditions, PlacementRelation, PlacementTerm } from "#types/block";

export interface PlacementConstants {
  /** Blocks constant name to block id without the namespace. */
  blocks: Map<string, string>;
  /** BlockTags constant name to tag path. */
  tags: Map<string, string>;
}

interface PlacementData {
  conditions: PlacementConditions;
  complex: boolean;
}

interface PlacementParser {
  parse(className: string, blockId?: string, field?: Parser.SyntaxNode): PlacementData;
}

type Relation = "below" | "above" | "north" | "east" | "south" | "west" | "sides" | "adjacent" | "attached" | "self";
type Direction = "up" | "down" | "north" | "east" | "south" | "west" | "attached";

interface VarInfo {
  relation?: Relation;
  kind: "block" | "fluid" | "direction";
}

interface Env {
  vars: Map<string, VarInfo>;
  /** Block ids a local variable may hold, when its initializer is a constant or ternary. */
  blocks: Map<string, string[]>;
  loop: Relation | null;
  stateValues: Map<string, string>;
}

type Formula =
  | { kind: "term"; relation: Relation | null; predicate: string }
  | { kind: "and"; parts: Formula[] }
  | { kind: "or"; parts: Formula[] }
  | { kind: "false" };

const TRUE: Formula = { kind: "and", parts: [] };
const FALSE: Formula = { kind: "false" };

interface MethodInfo {
  method: Parser.SyntaxNode;
  owner: string;
}

interface ConstructorInfo {
  params: string[];
  assignments: Array<{ field: string; value: Parser.SyntaxNode }>;
  superArgs: Parser.SyntaxNode[] | null;
}

const FACE_DIRECTIONS: Record<string, Direction> = {
  UP: "up",
  DOWN: "down",
  NORTH: "north",
  EAST: "east",
  SOUTH: "south",
  WEST: "west",
};

export function createPlacementParser(sources: ClassSources, constants: PlacementConstants): PlacementParser {
  return new ParserImpl(sources, constants);
}

class ParserImpl implements PlacementParser {
  private readonly trees = new Map<string, Parser.Tree | null>();
  private readonly methods = new Map<string, MethodInfo | null>();
  private readonly results = new Map<string, PlacementData>();
  private readonly schemaCache = new Map<string, StateSchema>();
  private readonly methodIndex = new Map<string, Map<string, Parser.SyntaxNode[]>>();
  private readonly methodLookup = new Map<string, MethodInfo[]>();
  private readonly constructorLookup = new Map<string, ConstructorInfo | null>();
  private readonly decayCache = new Map<string, boolean>();
  private readonly statePropertyCache = new Map<string, { required: string[]; optional: string[] }>();
  private readonly fieldValues = new Map<string, { kind: "tag" | "block" | "direction"; value: string }>();
  private root = "";

  constructor(
    private readonly sources: ClassSources,
    private readonly constants: PlacementConstants,
  ) {}

  parse(className: string, blockId = className, field?: Parser.SyntaxNode): PlacementData {
    const cached = this.results.get(blockId);
    if (cached) return cached;
    const internal = this.sources.internalName(className);
    this.root = internal ?? "";
    this.fieldValues.clear();
    if (field) this.resolveFieldValues(className, field);
    else if (internal) this.resolveConstructorFields(internal, [], 0);
    let result: PlacementData = { conditions: [], complex: false };
    if (internal) {
      const survive = this.findMethod(internal, "canSurvive");
      // A canSurvive that replaces the block with another one is a decay rule, not a placement rule.
      const placement = survive && !this.decaysIntoBlock(survive.owner) ? survive : null;
      const info = placement ?? this.findMethod(internal, "mayPlaceOn");
      const stateBelow = !placement;
      if (info) {
        const { required, optional } = this.stateProperties(info, !stateBelow);
        if (required.length > 0 || optional.length > 0) {
          const schema = getCachedSchema(this.schemaCache, this.sources, internal);
          // The source may read a field alias (state.getValue(BASE)) whose property is named "bottom".
          const resolve = (name: string) =>
            schema.byField.get(name.toUpperCase()) ?? schema.properties.find(property => property.name === name);
          const names = [...required];
          const stateProperties = required.map(resolve);
          if (stateProperties.some(property => !property || property.values.length === 0)) {
            result = { conditions: null, complex: true };
            this.results.set(blockId, result);
            return result;
          }
          // Helper-derived properties are optional: ignore any the schema does not know.
          for (const name of optional) {
            if (names.includes(name)) continue;
            const property = resolve(name);
            if (!property || property.values.length === 0) continue;
            names.push(name);
            stateProperties.push(property);
          }
          if (names.length === 0) {
            result = this.parseEntry(info, stateBelow, new Map());
            this.results.set(blockId, result);
            return result;
          }
          const properties = names;
          const values = stateProperties.map(property => property!.values);
          const entries: Array<{ values: Map<string, string>; value: PlacementTerm[][] }> = [];
          for (const combination of combinations(properties, values)) {
            const parsed = this.parseEntry(info, stateBelow, combination);
            if (parsed.complex) {
              result = { conditions: null, complex: true };
              this.results.set(blockId, result);
              return result;
            }
            const named = new Map(
              properties.map((name, index) => [stateProperties[index]!.name, combination.get(name)!] as const),
            );
            entries.push({ values: named, value: parsed.conditions as PlacementTerm[][] });
          }
          const order = (name: string) =>
            schema.properties.findIndex(
              property => property.name === name || property.name === schema.byField.get(name.toUpperCase())?.name,
            );
          result = {
            conditions: collapseEquivalentValues(buildConditionalMap(entries, { order }), canonicalStateValue),
            complex: false,
          };
          this.results.set(blockId, result);
          return result;
        }
        result = this.parseEntry(info, stateBelow, new Map());
      }
    }
    this.results.set(blockId, result);
    return result;
  }

  /** State properties the top-level predicate branches on, plus any its helpers read. */
  private stateProperties(info: MethodInfo, stateIsSelf: boolean): { required: string[]; optional: string[] } {
    const key = `${this.root}:${info.owner}:${info.method.id}:${stateIsSelf}`;
    const cached = this.statePropertyCache.get(key);
    if (cached) return cached;
    const required = stateComparisonProperties(info.method, stateIsSelf);
    const optional = new Set<string>();
    let result: { required: string[]; optional: string[] } = { required, optional: [] };
    if (stateIsSelf) {
      for (const call of info.method.descendantsOfType("method_invocation")) {
        const name = call.childForFieldName("name")?.text;
        if (!name) continue;
        const object = call.childForFieldName("object")?.text;
        if (object && object !== "this") continue;
        const target = this.findMethods(this.root, name).find(
          candidate =>
            isBooleanMethod(candidate.method) ||
            (candidate.method.childForFieldName("type")?.text ?? "").endsWith("Direction"),
        );
        if (!target) continue;
        for (const inner of target.method.descendantsOfType("method_invocation")) {
          const property = placedStateName(inner);
          if (property) optional.add(property);
        }
      }
      result = { required, optional: [...optional] };
    }
    this.statePropertyCache.set(key, result);
    return result;
  }

  private resolveFieldValues(className: string, field: Parser.SyntaxNode): void {
    const creation = field.descendantsOfType("object_creation_expression").find(node => {
      const type = node.childForFieldName("type");
      return type?.text.split(".").pop() === className;
    });
    const internal = this.sources.internalName(className);
    if (!internal) return;
    this.resolveConstructorFields(internal, creation ? getMethodArguments(creation) : [], 0);
  }

  /** Walks the constructor chain so inherited fields such as growthDirection resolve. */
  private resolveConstructorFields(internal: string | null, args: Parser.SyntaxNode[], depth: number): void {
    if (!internal || depth > 8) return;
    const info = this.constructorInfo(internal, args.length);
    if (!info) return;
    const bindings = new Map<string, Parser.SyntaxNode>();
    info.params.forEach((param, index) => {
      const arg = args[index];
      if (arg) bindings.set(param, arg);
    });
    for (const assignment of info.assignments) {
      const value = this.constantValue(resolveBinding(assignment.value, bindings));
      if (value) this.fieldValues.set(assignment.field, value);
    }
    if (!info.superArgs) return;
    const superArgs = info.superArgs.map(arg => resolveBinding(arg, bindings));
    this.resolveConstructorFields(this.sources.header(internal)?.superClass ?? null, superArgs, depth + 1);
  }

  private constructorInfo(internal: string, arity: number): ConstructorInfo | null {
    const key = `${internal}:${arity}`;
    if (this.constructorLookup.has(key)) return this.constructorLookup.get(key) ?? null;
    const constructors = this.tree(internal)?.rootNode.descendantsOfType("constructor_declaration") ?? [];
    const constructor = constructors.find(ctor => parameterNames(ctor).length === arity) ?? constructors[0];
    let info: ConstructorInfo | null = null;
    if (constructor) {
      const params = parameterNames(constructor);
      const assignments: Array<{ field: string; value: Parser.SyntaxNode }> = [];
      const body = constructor.childForFieldName("body");
      for (const assignment of body?.descendantsOfType("assignment_expression") ?? []) {
        const left = assignment.childForFieldName("left");
        const right = assignment.childForFieldName("right");
        if (left?.type !== "field_access" || left.childForFieldName("object")?.text !== "this" || !right) continue;
        const field = left.childForFieldName("field")?.text;
        if (field) assignments.push({ field, value: right });
      }
      const superCall = body?.namedChildren.find(child => child.type === "explicit_constructor_invocation");
      info = { params, assignments, superArgs: superCall ? getMethodArguments(superCall) : null };
    }
    this.constructorLookup.set(key, info);
    return info;
  }

  private decaysIntoBlock(owner: string): boolean {
    const cached = this.decayCache.get(owner);
    if (cached !== undefined) return cached;
    // Most blocks never replace themselves; the string test avoids a full tree walk.
    let result = false;
    if (this.sources.source(owner)?.includes("pushEntitiesUp")) {
      for (const call of this.tree(owner)?.rootNode.descendantsOfType("method_invocation") ?? []) {
        if (call.childForFieldName("name")?.text !== "pushEntitiesUp") continue;
        const replacement = getMethodArguments(call)[1];
        if (!replacement) continue;
        const value = unwrapExpression(replacement);
        if (value.type === "method_invocation" && value.childForFieldName("name")?.text === "defaultBlockState") {
          result = true;
          break;
        }
      }
    }
    this.decayCache.set(owner, result);
    return result;
  }

  private constantValue(node: Parser.SyntaxNode): { kind: "tag" | "block" | "direction"; value: string } | null {
    const value = unwrapExpression(node);
    if (value.type === "field_access") {
      const object = value.childForFieldName("object")?.text;
      const field = value.childForFieldName("field")?.text;
      if (!field) return null;
      if (object === "Direction") {
        const dir = FACE_DIRECTIONS[field];
        return dir ? { kind: "direction", value: dir } : null;
      }
      if (object === "BlockTags") {
        const tag = this.constants.tags.get(field);
        return tag ? { kind: "tag", value: tag } : null;
      }
      if (object === "BlockIds" || object === "BlockItemIds" || object === "Blocks") {
        const block = this.constants.blocks.get(field);
        return block ? { kind: "block", value: block } : null;
      }
    }
    if (value.type === "method_invocation") {
      const access = fieldAccess(value.childForFieldName("object"));
      if (access && (access.object === "BlockItemIds" || access.object === "BlockIds")) {
        const block = this.constants.blocks.get(access.field);
        return block ? { kind: "block", value: block } : null;
      }
    }
    return null;
  }

  private parseEntry(info: MethodInfo, below: boolean, stateValues: Map<string, string>): PlacementData {
    const bindings = new Map<string, VarInfo>();
    const params = parameterNames(info.method);
    const relation: Relation = below ? "below" : "self";
    for (const param of params) {
      if (param === "state") bindings.set(param, { relation, kind: "block" });
      else if (param === "pos" || param === "belowPos") bindings.set(param, { relation, kind: "block" });
      else if (param === "direction" || param === "facing")
        bindings.set(param, { relation: "attached", kind: "direction" });
    }
    const formula = this.parseMethod(info, bindings, new Set(), stateValues);
    if (!formula) return { conditions: null, complex: true };
    if (formula.kind === "false") return { conditions: [], complex: false };
    const conditions = toClauses(formula);
    if (!conditions) return { conditions: null, complex: true };
    return { conditions, complex: false };
  }

  private parseMethod(
    info: MethodInfo,
    bindings: Map<string, VarInfo>,
    seen: Set<string>,
    stateValues: Map<string, string>,
  ): Formula | null {
    if (seen.size >= 32) return null;
    const key = `${info.owner}:${info.method.id}`;
    if (seen.has(key)) return null;
    seen.add(key);
    const body = info.method.childForFieldName("body");
    if (!body) return null;

    const env: Env = { vars: new Map(bindings), blocks: new Map(), loop: null, stateValues };
    const paths: Array<{ guard: Formula; result: Formula }> = [];
    let guard: Formula = TRUE;
    let complex = false;

    const walk = (node: Parser.SyntaxNode): boolean => {
      if (complex) return false;
      switch (node.type) {
        case "block":
        case "constructor_body":
          for (const child of node.namedChildren) {
            if (walk(child)) return true;
          }
          return false;
        case "local_variable_declaration": {
          for (const declarator of node.namedChildren) {
            if (declarator.type !== "variable_declarator") continue;
            const name = declarator.childForFieldName("name")?.text;
            const value = declarator.childForFieldName("value");
            if (!name || !value) continue;
            const neighbor = this.neighborInfo(value, env);
            if (neighbor) env.vars.set(name, neighbor);
            else {
              const blocks = this.blockValues(value);
              if (blocks) env.blocks.set(name, blocks);
              else {
                const dir = this.direction(value, env);
                if (dir)
                  env.vars.set(name, {
                    relation: dir === "attached" ? "attached" : relationForDirection(dir),
                    kind: "direction",
                  });
              }
            }
          }
          return false;
        }
        case "expression_statement": {
          const expression = node.namedChildren[0];
          if (expression?.type === "assignment_expression") {
            const left = expression.childForFieldName("left");
            const right = expression.childForFieldName("right");
            if (left?.type === "identifier" && right) {
              const neighbor = this.neighborInfo(right, env);
              if (neighbor) env.vars.set(left.text, neighbor);
              else env.vars.delete(left.text);
            }
          }
          return false;
        }
        case "if_statement": {
          const condition = node.childForFieldName("condition");
          const consequence = node.childForFieldName("consequence");
          const alternative = node.childForFieldName("alternative");
          if (!condition || !consequence) {
            complex = true;
            return false;
          }
          const pure = evaluatePure(condition, env);
          if (pure !== null) {
            if (pure) return walk(consequence);
            return alternative ? walk(alternative) : false;
          }
          const conditionValue = unwrapExpression(condition);
          const isNot = conditionValue.type === "unary_expression" && conditionValue.child(0)?.text === "!";
          const innerNode = isNot ? getInnerExpression(conditionValue) : null;
          const innerFormula = innerNode ? this.expression(innerNode, env, info.owner, seen) : null;
          const formula = isNot ? null : this.expression(condition, env, info.owner, seen);
          const branchFormula = isNot ? (innerFormula ? negate(innerFormula) : null) : formula;
          const elseFormula = isNot ? innerFormula : formula ? negate(formula) : null;
          if ((isNot && !innerFormula) || (!isNot && !formula)) {
            complex = true;
            return false;
          }
          const saved = guard;
          const simpleExpression = simpleReturnExpression(consequence);
          if (simpleExpression !== undefined && !alternative) {
            const result = this.returnFormula(simpleExpression, env, info.owner, seen);
            if (!result || !elseFormula) {
              complex = true;
              return false;
            }
            if (result.kind !== "false") {
              if (!branchFormula) {
                complex = true;
                return false;
              }
              paths.push({ guard: andFormula([saved, branchFormula]), result });
            }
            guard = andFormula([saved, elseFormula]);
            return false;
          }
          if (alternative) {
            if (!branchFormula || !elseFormula) {
              complex = true;
              return false;
            }
            const branch = (branchNode: Parser.SyntaxNode, branchGuard: Formula): { returned: boolean } => {
              const previous = guard;
              guard = branchGuard;
              const expression = simpleReturnExpression(branchNode);
              let returned = false;
              if (expression !== undefined) {
                const result = this.returnFormula(expression, env, info.owner, seen);
                if (!result) complex = true;
                else if (result.kind !== "false") paths.push({ guard, result });
                returned = true;
              } else {
                returned = walk(branchNode);
              }
              guard = previous;
              return { returned };
            };
            const first = branch(consequence, andFormula([saved, branchFormula]));
            const second = branch(alternative, andFormula([saved, elseFormula]));
            if (complex) return false;
            if (first.returned && second.returned) {
              guard = FALSE;
              return true;
            }
            if (first.returned) {
              guard = andFormula([saved, elseFormula]);
              return false;
            }
            if (second.returned) {
              guard = andFormula([saved, branchFormula]);
              return false;
            }
            guard = saved;
            return false;
          }
          if (!branchFormula) {
            complex = true;
            return false;
          }
          guard = andFormula([saved, branchFormula]);
          const returned = walk(consequence);
          guard = returned ? andFormula([saved, elseFormula ?? FALSE]) : saved;
          return false;
        }
        case "return_statement": {
          const expression = node.namedChildren[0];
          const result = this.returnFormula(expression ?? null, env, info.owner, seen);
          if (!result) {
            complex = true;
            return true;
          }
          if (result.kind !== "false") paths.push({ guard, result });
          return true;
        }
        case "enhanced_for_statement":
        case "for_statement": {
          const iterable =
            node.type === "enhanced_for_statement" ? node.childForFieldName("value") : node.childForFieldName("init");
          const loopRelation = iterable ? loopRelationFor(iterable) : null;
          if (!loopRelation) {
            if (containsReturn(node)) complex = true;
            return false;
          }
          const name =
            node.type === "enhanced_for_statement"
              ? (node.childForFieldName("name")?.text ?? "")
              : loopVariableName(node);
          const previous = env.vars.get(name);
          if (name) env.vars.set(name, { relation: loopRelation, kind: "direction" });
          const loopBody = node.childForFieldName("body");
          if (loopBody) walk(loopBody);
          if (name) {
            if (previous) env.vars.set(name, previous);
            else env.vars.delete(name);
          }
          return false;
        }
        case "try_statement": {
          const tryBody = node.childForFieldName("body");
          if (tryBody) walk(tryBody);
          return false;
        }
        case "switch_statement":
        case "switch_expression":
          complex = true;
          return false;
        case "throw_statement":
          return false;
        case "line_comment":
        case "block_comment":
          return false;
        default:
          if (containsReturn(node)) complex = true;
          return false;
      }
    };

    walk(body);
    if (complex) return null;
    if (paths.length === 0) return FALSE;
    return orFormula(paths.map(path => andFormula([path.guard, path.result])));
  }

  private returnFormula(node: Parser.SyntaxNode | null, env: Env, owner: string, seen: Set<string>): Formula | null {
    if (!node) return FALSE;
    if (node.type === "true") return TRUE;
    if (node.type === "false") return FALSE;
    return this.expression(node, env, owner, seen);
  }

  private expression(node: Parser.SyntaxNode, env: Env, owner: string, seen: Set<string>): Formula | null {
    const value = unwrapExpression(node);
    if (value.type === "true") return TRUE;
    if (value.type === "false") return FALSE;
    const pure = evaluatePure(value, env);
    if (pure !== null) return pure ? TRUE : FALSE;

    const binary = getBinaryOperands(value);
    if (binary) {
      if (binary.operator === "&&" || binary.operator === "||") {
        const leftPure = evaluatePure(binary.left, env);
        const rightPure = evaluatePure(binary.right, env);
        if (binary.operator === "&&") {
          if (leftPure === false || rightPure === false) return FALSE;
          if (leftPure === true) return this.expression(binary.right, env, owner, seen);
          if (rightPure === true) return this.expression(binary.left, env, owner, seen);
        } else {
          if (leftPure === true || rightPure === true) return TRUE;
          if (leftPure === false) return this.expression(binary.right, env, owner, seen);
          if (rightPure === false) return this.expression(binary.left, env, owner, seen);
        }
        const left = this.expression(binary.left, env, owner, seen);
        const right = this.expression(binary.right, env, owner, seen);
        if (!left || !right) return null;
        return binary.operator === "&&" ? andFormula([left, right]) : orFormula([left, right]);
      }
      if (binary.operator === "==" || binary.operator === "!=") {
        const directionMatch = this.directionComparison(binary.left, binary.right, env);
        if (directionMatch !== null) return directionMatch ? TRUE : FALSE;
        // A neighbour's state is not part of this block's own state map.
        if (isStateValueCall(binary.left) || isStateValueCall(binary.right)) return TRUE;
        return null;
      }
      if (["<", "<=", ">", ">="].includes(binary.operator)) {
        const odds = this.oddsComparison(binary.left, binary.operator, binary.right, env);
        if (odds) return odds;
        const light = lightComparison(binary.left, binary.operator, binary.right);
        if (light) return { kind: "term", relation: null, predicate: light };
        const reversed = lightComparison(binary.right, reverseOperator(binary.operator), binary.left);
        if (reversed) return { kind: "term", relation: null, predicate: reversed };
        return null;
      }
      return null;
    }

    if (value.type === "ternary_expression") {
      const { condition, consequence, alternative } = ternaryParts(value);
      const test = condition ? evaluatePure(condition, env) : null;
      if (test !== null) {
        const branch = test ? consequence : alternative;
        return branch ? this.expression(branch, env, owner, seen) : null;
      }
      const conditionFormula = condition ? this.expression(condition, env, owner, seen) : null;
      const consequenceFormula = consequence ? this.expression(consequence, env, owner, seen) : null;
      const alternativeFormula = alternative ? this.expression(alternative, env, owner, seen) : null;
      if (!conditionFormula || !consequenceFormula || !alternativeFormula) return null;
      const negated = negate(conditionFormula);
      if (!negated) return null;
      return orFormula([andFormula([conditionFormula, consequenceFormula]), andFormula([negated, alternativeFormula])]);
    }

    if (value.type === "unary_expression" && value.child(0)?.text === "!") {
      const inner = getInnerExpression(value);
      const negatedPure = inner ? evaluatePure(inner, env) : null;
      if (negatedPure !== null) return negatedPure ? FALSE : TRUE;
      const formula = inner ? this.expression(inner, env, owner, seen) : null;
      return formula ? negate(formula) : null;
    }

    if (value.type !== "method_invocation") return null;
    return this.method(value, env, owner, seen);
  }

  private method(node: Parser.SyntaxNode, env: Env, owner: string, seen: Set<string>): Formula | null {
    const name = node.childForFieldName("name")?.text ?? "";
    const object = node.childForFieldName("object");
    const args = getMethodArguments(node);

    if (name === "isFaceSturdy") {
      const target = this.supportTarget(args[1], env);
      if (target === null || "kind" in target) return target;
      const face = faceFor(this.direction(args[2], env));
      const type = supportType(args[3]);
      return { kind: "term", relation: target.relation, predicate: supportPredicate(target.relation, face, type) };
    }
    if (name === "canSupportRigidBlock") {
      const target = this.supportTarget(args[1], env);
      if (target === null || "kind" in target) return target;
      return {
        kind: "term",
        relation: target.relation,
        predicate: target.relation === "attached" ? "rim" : "topFaceRim",
      };
    }
    if (name === "canSupportCenter") {
      const target = this.supportTarget(args[1], env);
      if (target === null || "kind" in target) return target;
      const face = faceFor(this.direction(args[2], env));
      return {
        kind: "term",
        relation: target.relation,
        predicate: target.relation === "attached" ? "center" : `${face}Center`,
      };
    }
    if (name === "isEmpty") {
      const receiver = node.childForFieldName("object");
      const value = receiver ? unwrapExpression(receiver) : null;
      if (value?.type === "method_invocation" && value.childForFieldName("name")?.text === "getFaceShape") {
        const faceArgs = getMethodArguments(value);
        const shapeNode = value.childForFieldName("object");
        const shape = shapeNode ? unwrapExpression(shapeNode) : null;
        if (shape?.type === "method_invocation" && shape.childForFieldName("name")?.text === "getCollisionShape") {
          const relation = this.shapeRelation(shape, env);
          if (!relation) return null;
          const face = faceFor(this.direction(faceArgs[0], env));
          return { kind: "term", relation, predicate: `${face}Collision` };
        }
      }
      return null;
    }
    if (name === "isHorizontal" || name === "isVertical") return TRUE;
    if (name === "isWaterAt") {
      const relation = this.neighborRelation(args[0], env);
      return { kind: "term", relation: relation === "self" ? null : relation, predicate: "water" };
    }
    if (name === "isSourceOfType") {
      const relation = object ? this.neighborRelation(object, env) : null;
      if (!relation) return null;
      const fluid = fieldAccess(args[0]);
      if (!fluid) return null;
      if (fluid.object === "FluidTags") {
        if (fluid.field === "LAVA") return { kind: "term", relation, predicate: "lava" };
        if (fluid.field === "WATER") return { kind: "term", relation, predicate: "water" };
        return { kind: "term", relation, predicate: `fluidTag=minecraft:${fluid.field.toLowerCase()}` };
      }
      if (fluid.object === "Fluids") {
        if (fluid.field === "WATER") return { kind: "term", relation, predicate: "water" };
        if (fluid.field === "LAVA") return { kind: "term", relation, predicate: "lava" };
        if (fluid.field === "EMPTY") return { kind: "term", relation, predicate: "empty" };
      }
      return null;
    }
    if (name === "canSeeSky") {
      const relation = this.neighborRelation(args[0], env);
      return { kind: "term", relation: relation === "self" ? null : relation, predicate: "sky" };
    }
    if (name === "isEmptyBlock") {
      const relation = this.neighborRelation(args[0], env);
      if (!relation) return null;
      if (relation === "self") return { kind: "and", parts: [] };
      return { kind: "term", relation, predicate: "air" };
    }
    if (name === "is" || name === "isAir" || name === "isSolid" || name === "isSolidRender" || name === "liquid") {
      return this.predicate(node, name, env);
    }
    if (name === "isFaceFull") {
      const relation = this.shapeRelation(args[0], env);
      if (!relation) return null;
      const face = faceFor(this.direction(args[1], env));
      return { kind: "term", relation, predicate: `${face}Full` };
    }
    if (name === "getFluidState") return null;
    if (name === "isFull") return TRUE;
    if (name === "getValue") {
      const field = constantName(args[0])?.toLowerCase();
      if (node.childForFieldName("object")?.text === "state") {
        const value = field ? env.stateValues.get(field) : undefined;
        if (value === undefined) return null;
        return value === "true" ? TRUE : FALSE;
      }
      // A neighbour's state property is outside this block's state evaluation.
      return TRUE;
    }
    if (name === "getRawBrightness") return null;

    // Any other boolean helper is part of the placement predicate; follow it with a depth bound.
    return this.follow(name, object, args, owner, env, seen);
  }

  private predicate(node: Parser.SyntaxNode, name: string, env: Env): Formula | null {
    const object = node.childForFieldName("object");
    const info = object ? this.neighborInfo(object, env) : null;
    const self = !info?.relation || info.relation === "self";
    // A fluid at the block's own position is still a placement requirement.
    if (self && info?.kind !== "fluid") return { kind: "and", parts: [] };
    const relation: Relation | null = self ? null : info!.relation!;

    if (name === "isAir") return { kind: "term", relation, predicate: "air" };
    if (name === "isSolid") return { kind: "term", relation, predicate: "solid" };
    if (name === "isSolidRender") return { kind: "term", relation, predicate: "solidRender" };
    if (name === "liquid") return { kind: "term", relation, predicate: "liquid" };
    if (name !== "is") return null;

    const first = getMethodArguments(node)[0];
    if (!first) return null;
    const arg = unwrapExpression(first);

    const block = this.blockMethod(arg, relation);
    if (block) return block;

    if (arg.type === "identifier") {
      const ids = env.blocks.get(arg.text);
      if (ids) {
        return orFormula(
          ids.map(id => ({
            kind: "term" as const,
            relation,
            predicate: id === "air" ? "air" : `block=minecraft:${id}`,
          })),
        );
      }
    }

    const access = fieldAccess(arg);
    if (!access) {
      if (arg.type === "this") return { kind: "term", relation, predicate: "self" };
      return null;
    }
    if (access.object === "this") {
      const fieldValue = this.fieldValues.get(access.field);
      if (!fieldValue) return null;
      return {
        kind: "term",
        relation,
        predicate:
          fieldValue.kind === "tag" ? `tag=minecraft:${fieldValue.value}` : `block=minecraft:${fieldValue.value}`,
      };
    }
    if (access.object === "Blocks") {
      if (access.field === "AIR") return { kind: "term", relation, predicate: "air" };
      const id = this.constants.blocks.get(access.field);
      return id ? { kind: "term", relation, predicate: `block=minecraft:${id}` } : null;
    }
    if (access.object === "BlockTags") {
      const id = this.constants.tags.get(access.field);
      return id ? { kind: "term", relation, predicate: `tag=minecraft:${id}` } : null;
    }
    if (access.object === "FluidTags") {
      if (access.field === "LAVA") return { kind: "term", relation, predicate: "lava" };
      if (access.field === "WATER") return { kind: "term", relation, predicate: "water" };
      // shortcut: fluid tag constants are lowercased; add a fluid-tag id map if they diverge.
      return { kind: "term", relation, predicate: `fluidTag=minecraft:${access.field.toLowerCase()}` };
    }
    if (access.object === "Fluids") {
      if (access.field === "WATER") return { kind: "term", relation, predicate: "water" };
      if (access.field === "LAVA") return { kind: "term", relation, predicate: "lava" };
      if (access.field === "EMPTY") return { kind: "term", relation, predicate: "empty" };
    }
    return null;
  }

  /** Block ids a constant or ternary initializer can hold. */
  private blockValues(node: Parser.SyntaxNode): string[] | null {
    const value = unwrapExpression(node);
    if (value.type === "ternary_expression") {
      const consequence = value.childForFieldName("consequence");
      const alternative = value.childForFieldName("alternative");
      const left = consequence ? this.blockValues(consequence) : null;
      const right = alternative ? this.blockValues(alternative) : null;
      return left && right ? [...new Set([...left, ...right])] : null;
    }
    const access = fieldAccess(value);
    if (access?.object === "Blocks") {
      const id = this.constants.blocks.get(access.field);
      return id ? [id] : null;
    }
    if (access?.object === "this") {
      const fieldValue = this.fieldValues.get(access.field);
      return fieldValue?.kind === "block" ? [fieldValue.value] : null;
    }
    return null;
  }

  /** Resolves a `this.getThing()` receiver to the class its method declares. */
  private receiverClass(object: Parser.SyntaxNode | null): string | null {
    if (!object) return null;
    const value = unwrapExpression(object);
    if (value.type !== "method_invocation") return null;
    if (value.childForFieldName("object")?.text !== "this") return null;
    const name = value.childForFieldName("name")?.text;
    if (!name) return null;
    for (const target of this.findMethods(this.root, name)) {
      const type = target.method.childForFieldName("type")?.text;
      if (!type) continue;
      const internal = this.sources.internalName(type.split(".").pop()!);
      if (internal) return internal;
    }
    return null;
  }

  /** A helper that switches on a state value and returns a direction. */
  private switchDirection(node: Parser.SyntaxNode, env: Env): Direction | null {
    const name = node.childForFieldName("name")?.text;
    if (!name) return null;
    for (const target of this.findMethods(this.root, name)) {
      const returned = target.method.childForFieldName("body")?.descendantsOfType("return_statement")[0]
        ?.namedChildren[0];
      if (!returned) continue;
      const value = unwrapExpression(returned);
      if (value.type !== "switch_expression") continue;
      const selector = value.namedChildren[0];
      const property = selector ? placedStateName(unwrapExpression(selector)) : null;
      const selected = property ? env.stateValues.get(property) : undefined;
      if (selected === undefined) return null;
      let fallback: Parser.SyntaxNode | null = null;
      for (const rule of value.descendantsOfType("switch_rule")) {
        const label = rule.namedChildren.find(child => child.type === "switch_label");
        const expression = rule.namedChildren.find(child => child.type === "expression_statement");
        if (!label || !expression) continue;
        const text = label.text.toLowerCase();
        if (text.includes("default")) {
          fallback = expression.namedChildren[0] ?? null;
          continue;
        }
        const constant = text.replace(/^case\s+/, "").trim();
        if (constant === selected.toLowerCase()) return this.direction(expression.namedChildren[0] ?? undefined, env);
      }
      if (fallback) return this.direction(fallback, env);
    }
    return null;
  }

  private directionComparison(left: Parser.SyntaxNode, right: Parser.SyntaxNode, env: Env): boolean | null {
    for (const [candidate, constant] of [
      [left, right],
      [right, left],
    ] as const) {
      const access = fieldAccess(unwrapExpression(constant));
      if (access?.object !== "Direction") continue;
      const expected = FACE_DIRECTIONS[access.field];
      const actual = this.direction(candidate, env);
      if (!expected || !actual) continue;
      return actual === expected;
    }
    return null;
  }

  /** `this.getHeadBlock()`-style calls resolve to the block constant they return. */
  private blockMethod(node: Parser.SyntaxNode, relation: Relation | null): Formula | null {
    const value = unwrapExpression(node);
    if (value.type !== "method_invocation") return null;
    if (value.childForFieldName("object")?.text !== "this") return null;
    if (getMethodArguments(value).length > 0) return null;
    const name = value.childForFieldName("name")?.text;
    if (!name) return null;
    for (const target of this.findMethods(this.root, name)) {
      if (!(target.method.childForFieldName("type")?.text ?? "").endsWith("Block")) continue;
      const returned = target.method.childForFieldName("body")?.descendantsOfType("return_statement")[0]
        ?.namedChildren[0];
      if (!returned) continue;
      const inner = unwrapExpression(returned);
      if (inner.type === "this") return { kind: "term", relation, predicate: "self" };
      const access = fieldAccess(inner);
      if (access?.object !== "Blocks") continue;
      if (access.field === "AIR") return { kind: "term", relation, predicate: "air" };
      const id = this.constants.blocks.get(access.field);
      if (id) return { kind: "term", relation, predicate: `block=minecraft:${id}` };
    }
    return null;
  }

  private follow(
    name: string,
    object: Parser.SyntaxNode | null,
    args: Parser.SyntaxNode[],
    owner: string,
    env: Env,
    seen: Set<string>,
  ): Formula | null {
    const objectName = object?.text;
    const start =
      objectName === "super"
        ? (this.sources.header(owner)?.superClass ?? null)
        : objectName === "this" || !objectName
          ? this.root
          : /^[A-Z]/.test(objectName)
            ? (this.sources.internalName(objectName) ?? owner)
            : (this.receiverClass(object) ?? owner);
    if (!start) return null;

    const candidates = this.findMethods(start, name).filter(target => isBooleanMethod(target.method));
    const targets = candidates[0] ? candidates.filter(target => target.owner === candidates[0]!.owner) : candidates;
    for (const target of targets) {
      const bindings = new Map<string, VarInfo>();
      const params = parameterNames(target.method);
      for (let i = 0; i < params.length; i++) {
        const param = params[i]!;
        const arg = args[i];
        if (!arg || param === "level" || param === "random" || param === "context" || param === "ticks") continue;
        if (param === "direction" || param === "facing") {
          const relation = this.relationForArg(arg, env);
          if (relation) bindings.set(param, { relation, kind: "direction" });
          continue;
        }
        const info = this.neighborInfo(arg, env);
        if (info) bindings.set(param, info);
        else {
          const relation = this.relationForArg(arg, env);
          if (relation) bindings.set(param, { relation, kind: "direction" });
        }
      }
      const formula = this.parseMethod(target, bindings, new Set(seen), env.stateValues);
      if (formula) return formula;
    }
    return null;
  }

  private neighborInfo(node: Parser.SyntaxNode, env: Env): VarInfo | null {
    const value = unwrapExpression(node);
    if (value.type === "identifier" || value.type === "field_access") {
      const name = value.childForFieldName("field")?.text ?? value.text;
      if (value.type === "field_access") {
        const object = value.childForFieldName("object")?.text;
        if (object === "Direction") {
          const dir = FACE_DIRECTIONS[name];
          if (dir) return { relation: relationForDirection(dir), kind: "direction" };
        }
      }
      const known = env.vars.get(name);
      if (known) return known;
      if (name === "pos") return { relation: "self", kind: "block" };
      return null;
    }
    if (value.type !== "method_invocation") return null;

    const name = value.childForFieldName("name")?.text;
    const args = getMethodArguments(value);
    if (name === "below") return { relation: "below", kind: "block" };
    if (name === "above") return { relation: "above", kind: "block" };
    if (name === "relative") {
      const relation = args[0] ? this.relationForArg(args[0], env) : null;
      return relation ? { relation, kind: "block" } : null;
    }
    if (name === "getBlockState" || name === "getFluidState") {
      const info = args[0] ? this.neighborInfo(args[0], env) : null;
      return info ? { ...info, kind: name === "getFluidState" ? "fluid" : "block" } : null;
    }
    if (name === "getValue") {
      const field = constantName(args[0]);
      if (field === "FACING" || field === "HORIZONTAL_FACING") return { relation: "attached", kind: "direction" };
    }
    return null;
  }

  /** Direction argument resolved to a block relation, preserving loop relations. */
  private relationForArg(node: Parser.SyntaxNode | undefined, env: Env): Relation | null {
    if (!node) return null;
    const value = unwrapExpression(node);
    if (value.type === "identifier") {
      const info = env.vars.get(value.text);
      return info?.kind === "direction" ? (info.relation ?? null) : null;
    }
    if (value.type === "field_access") {
      const object = value.childForFieldName("object")?.text;
      const field = value.childForFieldName("field")?.text;
      if (object === "Direction" && field) {
        const dir = FACE_DIRECTIONS[field];
        return dir ? relationForDirection(dir) : null;
      }
      if (object === "this" && field) {
        const fieldValue = this.fieldValues.get(field);
        return fieldValue?.kind === "direction" ? relationForDirection(fieldValue.value as Direction) : null;
      }
      return env.vars.get(field ?? "")?.relation ?? null;
    }
    if (value.type === "method_invocation") {
      const name = value.childForFieldName("name")?.text;
      if (name === "getOpposite") {
        const inner = this.relationForArg(value.childForFieldName("object") ?? undefined, env);
        return inner ? flipRelation(inner) : null;
      }
      if (name === "getValue") {
        const field = constantName(getMethodArguments(value)[0]);
        const direction = stateValueDirection(field, env);
        if (direction) return relationForDirection(direction);
      }
      if (this.returnsDirection(value)) return "attached";
    }
    return null;
  }

  private shapeRelation(node: Parser.SyntaxNode | undefined, env: Env): Relation | null {
    if (!node) return null;
    const value = unwrapExpression(node);
    if (value.type === "method_invocation") {
      const name = value.childForFieldName("name")?.text;
      if (
        name === "getBlockSupportShape" ||
        name === "getCollisionShape" ||
        name === "getShape" ||
        name === "getOcclusionShape"
      ) {
        const args = getMethodArguments(value);
        for (const index of [2, 1]) {
          const relation = this.neighborRelation(args[index], env);
          if (relation) return relation;
        }
        return null;
      }
    }
    return this.neighborRelation(value, env);
  }

  private oddsComparison(
    left: Parser.SyntaxNode,
    operator: string,
    right: Parser.SyntaxNode,
    env: Env,
  ): Formula | null {
    if (operator !== ">") return null;
    const value = unwrapExpression(left);
    if (value.type !== "method_invocation") return null;
    const name = value.childForFieldName("name")?.text;
    if (name !== "getIgniteOdds" && name !== "getBurnOdds") return null;
    if (getNumberLiteral(unwrapExpression(right)) !== 0) return null;
    const relation = this.neighborRelation(getMethodArguments(value)[0], env);
    if (!relation) return null;
    return {
      kind: "term",
      relation,
      predicate: name === "getIgniteOdds" ? "igniteOdds>0" : "burnOdds>0",
    };
  }

  private neighborRelation(node: Parser.SyntaxNode | undefined, env: Env): Relation | null {
    if (!node) return null;
    return this.neighborInfo(node, env)?.relation ?? null;
  }

  /** A neighbour relation, `TRUE` when the check points at this block, or null when unknown. */
  private supportTarget(node: Parser.SyntaxNode | undefined, env: Env): { relation: Relation } | Formula | null {
    const relation = this.neighborRelation(node, env);
    if (!relation) return null;
    return relation === "self" ? TRUE : { relation };
  }

  private direction(node: Parser.SyntaxNode | undefined, env: Env): Direction | null {
    if (!node) return null;
    const value = unwrapExpression(node);
    if (value.type === "field_access") {
      const object = value.childForFieldName("object")?.text;
      const field = value.childForFieldName("field")?.text;
      if (object === "Direction" && field) return FACE_DIRECTIONS[field] ?? null;
      if (object === "this" && field) {
        const fieldValue = this.fieldValues.get(field);
        if (fieldValue?.kind === "direction") return fieldValue.value as Direction;
      }
    }
    if (value.type === "identifier") {
      const info = env.vars.get(value.text);
      if (!info) return null;
      if (info.kind === "direction" && info.relation) {
        if (info.relation === "below") return "down";
        if (info.relation === "above") return "up";
        if (info.relation === "attached" || info.relation === "sides" || info.relation === "adjacent")
          return "attached";
        if (info.relation === "self") return null;
        return info.relation;
      }
      return null;
    }
    if (value.type === "method_invocation") {
      const name = value.childForFieldName("name")?.text;
      if (name === "getOpposite") {
        const inner = this.direction(value.childForFieldName("object") ?? undefined, env);
        return inner ? oppositeDirection(inner) : null;
      }
      if (name === "getValue") {
        const field = constantName(getMethodArguments(value)[0]);
        const direction = stateValueDirection(field, env);
        if (direction) return direction;
      }
      const switched = this.switchDirection(value, env);
      if (switched) return switched;
      if (this.returnsDirection(value)) return "attached";
    }
    return null;
  }

  private returnsDirection(node: Parser.SyntaxNode): boolean {
    if (node.type !== "method_invocation") return false;
    const name = node.childForFieldName("name")?.text;
    if (!name) return false;
    return this.findMethods(this.root, name).some(info => info.method.childForFieldName("type")?.text === "Direction");
  }

  private findMethods(internalName: string, name: string): MethodInfo[] {
    const key = `${internalName}:${name}`;
    const cached = this.methodLookup.get(key);
    if (cached) return cached;
    const methods: MethodInfo[] = [];
    let current: string | null = internalName;
    while (current) {
      for (const method of this.methodsOf(current).get(name) ?? []) methods.push({ method, owner: current });
      current = this.sources.header(current)?.superClass ?? null;
    }
    this.methodLookup.set(key, methods);
    return methods;
  }

  /** Method declarations by name, parsed once per class. */
  private methodsOf(internalName: string): Map<string, Parser.SyntaxNode[]> {
    const cached = this.methodIndex.get(internalName);
    if (cached) return cached;
    const index = new Map<string, Parser.SyntaxNode[]>();
    for (const method of this.tree(internalName)?.rootNode.descendantsOfType("method_declaration") ?? []) {
      const name = method.childForFieldName("name")?.text;
      if (!name) continue;
      const list = index.get(name);
      if (list) list.push(method);
      else index.set(name, [method]);
    }
    this.methodIndex.set(internalName, index);
    return index;
  }

  private findMethod(internalName: string, name: string): MethodInfo | null {
    const key = `${internalName}:${name}`;
    if (this.methods.has(key)) return this.methods.get(key) ?? null;
    const method = this.findMethods(internalName, name)[0] ?? null;
    this.methods.set(key, method);
    return method;
  }

  private tree(internalName: string): Parser.Tree | null {
    if (this.trees.has(internalName)) return this.trees.get(internalName) ?? null;
    const source = this.sources.source(internalName);
    const tree = source ? parseJavaSource(source) : null;
    this.trees.set(internalName, tree);
    return tree;
  }
}

function fieldAccess(node: Parser.SyntaxNode | null | undefined): { object: string; field: string } | null {
  if (!node) return null;
  const value = unwrapExpression(node);
  if (value.type !== "field_access") return null;
  return {
    object: value.childForFieldName("object")?.text ?? "",
    field: value.childForFieldName("field")?.text ?? "",
  };
}

function constantName(node: Parser.SyntaxNode | undefined): string | null {
  if (!node) return null;
  const value = unwrapExpression(node);
  if (value.type === "identifier") return value.text;
  return fieldAccess(value)?.field ?? null;
}

function isBooleanMethod(method: Parser.SyntaxNode): boolean {
  const type = method.childForFieldName("type")?.text;
  return type === "boolean" || type === "Boolean";
}

function resolveBinding(node: Parser.SyntaxNode, bindings: Map<string, Parser.SyntaxNode>): Parser.SyntaxNode {
  let current = node;
  for (let i = 0; i < 8 && current.type === "identifier"; i++) {
    const next = bindings.get(current.text);
    if (!next) break;
    current = next;
  }
  return current;
}

function simpleReturnExpression(node: Parser.SyntaxNode): Parser.SyntaxNode | null | undefined {
  const value =
    node.type === "block"
      ? node.namedChildren.find(child => child.type !== "line_comment" && child.type !== "block_comment")
      : node;
  if (!value || value.type !== "return_statement") return undefined;
  return value.namedChildren[0] ?? null;
}

function containsReturn(node: Parser.SyntaxNode): boolean {
  return node.descendantsOfType("return_statement").length > 0;
}

function loopRelationFor(node: Parser.SyntaxNode): Relation | null {
  const text = node.text;
  if (text.includes("Plane.HORIZONTAL")) return "sides";
  if (text.includes("Direction.values") || text === "DIRECTIONS") return "adjacent";
  return null;
}

function loopVariableName(node: Parser.SyntaxNode): string {
  const init = node.childForFieldName("init");
  const declarator = init ? getVariableDeclarator(init) : null;
  return declarator?.name ?? "";
}

function verticalDirection(value: string | null): Direction | null {
  if (value === "up") return "up";
  if (value === "down") return "down";
  return null;
}

function stateValueDirection(field: string | null, env: Env): Direction | null {
  if (field === "FACING" || field === "HORIZONTAL_FACING") return "attached";
  if (field === "TIP_DIRECTION" || field === "VERTICAL_DIRECTION") {
    return verticalDirection(env.stateValues.get(field.toLowerCase()) ?? null);
  }
  return null;
}

function relationForDirection(dir: Direction): Relation {
  return dir === "up" ? "above" : dir === "down" ? "below" : dir;
}

function flipRelation(relation: Relation): Relation {
  if (relation === "below") return "above";
  if (relation === "above") return "below";
  if (relation === "north") return "south";
  if (relation === "south") return "north";
  if (relation === "east") return "west";
  if (relation === "west") return "east";
  return relation;
}

function oppositeDirection(dir: Direction): Direction {
  if (dir === "up") return "down";
  if (dir === "down") return "up";
  if (dir === "north") return "south";
  if (dir === "south") return "north";
  if (dir === "east") return "west";
  if (dir === "west") return "east";
  return "attached";
}

function supportPredicate(
  relation: Relation,
  face: "topFace" | "bottomFace" | "sideFace",
  type: "Full" | "Center" | "Rim",
): string {
  return relation === "attached" ? type.toLowerCase() : `${face}${type}`;
}

function faceFor(dir: Direction | null): "topFace" | "bottomFace" | "sideFace" {
  if (dir === "up") return "topFace";
  if (dir === "down") return "bottomFace";
  return "sideFace";
}

function supportType(node: Parser.SyntaxNode | undefined): "Full" | "Center" | "Rim" {
  const text = node?.text ?? "";
  if (text.includes("CENTER")) return "Center";
  if (text.includes("RIGID")) return "Rim";
  return "Full";
}

function lightComparison(left: Parser.SyntaxNode, operator: string, right: Parser.SyntaxNode): string | null {
  if (!left.text.includes("getRawBrightness")) return null;
  const value = getNumberLiteral(unwrapExpression(right));
  if (value === null) return null;
  return `light${operator}${value}`;
}

function reverseOperator(operator: string): string {
  return operator === "<"
    ? ">"
    : operator === "<="
      ? ">="
      : operator === ">"
        ? "<"
        : operator === ">="
          ? "<="
          : operator;
}

function andFormula(parts: Formula[]): Formula {
  const flat: Formula[] = [];
  for (const part of parts) {
    if (part.kind === "false") return FALSE;
    if (part.kind === "and") flat.push(...part.parts);
    else flat.push(part);
  }
  if (flat.length === 0) return TRUE;
  if (flat.length === 1) return flat[0]!;
  return { kind: "and", parts: flat };
}

function orFormula(parts: Formula[]): Formula {
  const flat: Formula[] = [];
  for (const part of parts) {
    if (part.kind === "and" && part.parts.length === 0) return TRUE;
    if (part.kind === "or") flat.push(...part.parts);
    else flat.push(part);
  }
  if (flat.length === 0) return FALSE;
  if (flat.length === 1) return flat[0]!;
  return { kind: "or", parts: flat };
}

function evaluatePure(node: Parser.SyntaxNode, env: Env): boolean | null {
  const value = unwrapExpression(node);
  if (value.type === "true") return true;
  if (value.type === "false") return false;
  const binary = getBinaryOperands(value);
  if (binary) {
    if (binary.operator === "&&") {
      const left = evaluatePure(binary.left, env);
      const right = evaluatePure(binary.right, env);
      if (left === false || right === false) return false;
      return left === true && right === true ? true : null;
    }
    if (binary.operator === "||") {
      const left = evaluatePure(binary.left, env);
      const right = evaluatePure(binary.right, env);
      if (left === true || right === true) return true;
      return left === false && right === false ? false : null;
    }
    if (binary.operator === "==" || binary.operator === "!=") {
      const leftState = placedStateValue(binary.left, env);
      const rightState = placedStateValue(binary.right, env);
      if (leftState !== null || rightState !== null) {
        const left = leftState ?? constantValue(binary.left);
        const right = rightState ?? constantValue(binary.right);
        if (left === null || right === null) return null;
        const equal = left === right;
        return binary.operator === "==" ? equal : !equal;
      }
      // A neighbour's state or an unbound state property is outside this state's evaluation.
      if (isStateValueCall(binary.left) || isStateValueCall(binary.right)) return true;
      return null;
    }
    return null;
  }
  if (value.type === "unary_expression" && value.child(0)?.text === "!") {
    const inner = getInnerExpression(value);
    const pure = inner ? evaluatePure(inner, env) : null;
    return pure === null ? null : !pure;
  }
  if (value.type === "ternary_expression") {
    const { condition, consequence, alternative } = ternaryParts(value);
    const test = condition ? evaluatePure(condition, env) : null;
    if (test === null) return null;
    const branch = test ? consequence : alternative;
    return branch ? evaluatePure(branch, env) : null;
  }
  return null;
}

function ternaryParts(value: Parser.SyntaxNode): {
  condition: Parser.SyntaxNode | undefined;
  consequence: Parser.SyntaxNode | undefined;
  alternative: Parser.SyntaxNode | undefined;
} {
  return {
    condition: value.childForFieldName("condition") ?? undefined,
    consequence: value.childForFieldName("consequence") ?? undefined,
    alternative: value.childForFieldName("alternative") ?? undefined,
  };
}

function placedStateName(node: Parser.SyntaxNode | null | undefined): string | null {
  if (!node) return null;
  const value = unwrapExpression(node);
  if (value.type !== "method_invocation" || value.childForFieldName("name")?.text !== "getValue") return null;
  if (value.childForFieldName("object")?.text !== "state") return null;
  return constantName(getMethodArguments(value)[0])?.toLowerCase() ?? null;
}

function placedStateValue(node: Parser.SyntaxNode, env: Env): string | null {
  const name = placedStateName(node);
  return name && env.stateValues.has(name) ? env.stateValues.get(name)! : null;
}

function isStateValueCall(node: Parser.SyntaxNode | null | undefined): boolean {
  if (!node) return false;
  const value = unwrapExpression(node);
  return value.type === "method_invocation" && value.childForFieldName("name")?.text === "getValue";
}

function constantValue(node: Parser.SyntaxNode | null | undefined): string | null {
  if (!node) return null;
  const value = unwrapExpression(node);
  if (value.type === "true") return "true";
  if (value.type === "false") return "false";
  if (value.type === "string_literal") return stringValue(value);
  if (value.type === "decimal_integer_literal") return String(getNumberLiteral(value));
  if (value.type === "field_access") return value.childForFieldName("field")?.text.toLowerCase() ?? null;
  if (value.type === "identifier") return value.text.toLowerCase();
  return null;
}

function stateComparisonProperties(method: Parser.SyntaxNode, stateIsSelf: boolean): string[] {
  const names = new Set<string>();
  for (const binary of method.descendantsOfType("binary_expression")) {
    const operator = binary.child(1)?.text;
    if (operator !== "==" && operator !== "!=") continue;
    for (const side of [binary.childForFieldName("left"), binary.childForFieldName("right")]) {
      const name = placedStateName(side);
      if (name) names.add(name);
    }
  }
  // A state getter used directly as a condition (state.getValue(BASE) ? ... : ...) branches per state.
  if (stateIsSelf) {
    for (const call of method.descendantsOfType("method_invocation")) {
      const name = placedStateName(call);
      if (name === "tip_direction" || name === "vertical_direction") names.add(name);
    }
    const conditions = [...method.descendantsOfType("if_statement"), ...method.descendantsOfType("ternary_expression")];
    for (const node of conditions) {
      const condition = node.childForFieldName("condition");
      if (!condition) continue;
      for (const call of condition.descendantsOfType("method_invocation")) {
        const name = placedStateName(call);
        if (name) names.add(name);
      }
    }
  }
  return [...names];
}

function combinations(names: string[], values: string[][]): Map<string, string>[] {
  if (names.length === 0) return [new Map()];
  const result: Map<string, string>[] = [];
  const walk = (index: number, current: Map<string, string>): void => {
    if (index >= names.length) {
      result.push(new Map(current));
      return;
    }
    for (const value of values[index] ?? []) {
      current.set(names[index]!, value);
      walk(index + 1, current);
    }
    current.delete(names[index]!);
  };
  walk(0, new Map());
  return result;
}

type Term = Extract<Formula, { kind: "term" }>;
type Cnf = { kind: "true" } | { kind: "false" } | { kind: "clauses"; clauses: Term[][] };

const RELATION_ORDER: Record<PlacementRelation, number> = {
  below: 0,
  above: 1,
  sides: 2,
  adjacent: 3,
  north: 4,
  east: 5,
  south: 6,
  west: 7,
  attached: 8,
};

function toClauses(formula: Formula): PlacementTerm[][] | null {
  const cnf = toCnf(formula);
  if (!cnf) return null;
  if (cnf.kind !== "clauses") return [];
  const unique = new Map<string, PlacementTerm[]>();
  for (const clause of cnf.clauses) {
    const terms = clause.map(toTerm).toSorted(compareTerms);
    unique.set(clauseKey(terms), terms);
  }
  return [...unique.values()].toSorted(compareClauses);
}

function clauseKey(terms: PlacementTerm[]): string {
  return terms.map(term => `${term.relation ?? ""}|${term.predicate}|${term.negated ? 1 : 0}`).join("&");
}

function toTerm(term: Term): PlacementTerm {
  const base = term.predicate.startsWith("not") ? negatePredicate(term.predicate) : null;
  const predicate = base ?? term.predicate;
  const relation = term.relation && term.relation !== "self" ? term.relation : undefined;
  return {
    ...(relation ? { relation } : {}),
    predicate,
    ...(base ? { negated: true } : {}),
  };
}

function compareTerms(a: PlacementTerm, b: PlacementTerm): number {
  return (
    relationRank(a) - relationRank(b) ||
    a.predicate.localeCompare(b.predicate) ||
    Number(a.negated ?? false) - Number(b.negated ?? false)
  );
}

function compareClauses(a: PlacementTerm[], b: PlacementTerm[]): number {
  for (let index = 0; index < Math.min(a.length, b.length); index++) {
    const order = compareTerms(a[index]!, b[index]!);
    if (order !== 0) return order;
  }
  return a.length - b.length;
}

function relationRank(term: PlacementTerm): number {
  return term.relation ? RELATION_ORDER[term.relation] : 9;
}

function toCnf(formula: Formula): Cnf | null {
  if (formula.kind === "false") return { kind: "false" };
  if (formula.kind === "term") return { kind: "clauses", clauses: [[formula]] };
  if (formula.kind === "and") {
    const clauses: Term[][] = [];
    for (const part of formula.parts) {
      const cnf = toCnf(part);
      if (!cnf) return null;
      if (cnf.kind === "false") return cnf;
      if (cnf.kind === "clauses") clauses.push(...cnf.clauses);
    }
    return clauses.length === 0 ? { kind: "true" } : { kind: "clauses", clauses: dropTautologies(clauses) };
  }
  let result: Term[][] | null = null;
  for (const part of formula.parts) {
    const cnf = toCnf(part);
    if (!cnf) return null;
    if (cnf.kind === "true") return cnf;
    if (cnf.kind === "false") continue;
    if (result === null) result = cnf.clauses;
    else {
      const combined = distribute(result, cnf.clauses);
      if (!combined) return null;
      result = combined;
    }
  }
  return result === null ? { kind: "false" } : { kind: "clauses", clauses: dropTautologies(result) };
}

function dropTautologies(clauses: Term[][]): Term[][] {
  const kept = clauses.filter(clause => !isTautology(clause));
  return kept;
}

function isTautology(clause: Term[]): boolean {
  for (let i = 0; i < clause.length; i++) {
    for (let j = i + 1; j < clause.length; j++) {
      const a = clause[i]!;
      const b = clause[j]!;
      if (a.relation !== b.relation) continue;
      if (negatePredicate(a.predicate) === b.predicate) return true;
    }
  }
  return false;
}

function distribute(left: Term[][], right: Term[][]): Term[][] | null {
  const result: Term[][] = [];
  for (const a of left) {
    for (const b of right) {
      result.push(dedupeTerms([...a, ...b]));
      if (result.length > 64) return null;
    }
  }
  return result;
}

function dedupeTerms(terms: Term[]): Term[] {
  const seen = new Set<string>();
  const result: Term[] = [];
  for (const term of terms) {
    const key = `${term.relation ?? ""}|${term.predicate}`;
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(term);
  }
  return result;
}

function negate(formula: Formula): Formula | null {
  if (formula.kind === "false") return TRUE;
  if (formula.kind === "and" && formula.parts.length === 0) return FALSE;
  if (formula.kind === "term") {
    const predicate = negatePredicate(formula.predicate);
    return predicate ? { kind: "term", relation: formula.relation, predicate } : null;
  }
  if (formula.kind === "and") {
    const parts = formula.parts.map(negate);
    return parts.every((part): part is Formula => part !== null) ? orFormula(parts) : null;
  }
  const parts = formula.parts.map(negate);
  return parts.every((part): part is Formula => part !== null) ? andFormula(parts) : null;
}

const NEGATED: Record<string, string> = {
  solid: "notSolid",
  notSolid: "solid",
  liquid: "notLiquid",
  notLiquid: "liquid",
  lava: "notLava",
  notLava: "lava",
  water: "notWater",
  notWater: "water",
  empty: "notEmpty",
  notEmpty: "empty",
  air: "notAir",
  notAir: "air",
  sky: "notSky",
  notSky: "sky",
  full: "notFull",
  notFull: "full",
  topFaceCollision: "notTopFaceCollision",
  notTopFaceCollision: "topFaceCollision",
  bottomFaceCollision: "notBottomFaceCollision",
  notBottomFaceCollision: "bottomFaceCollision",
  sideFaceCollision: "notSideFaceCollision",
  notSideFaceCollision: "sideFaceCollision",
  center: "notCenter",
  notCenter: "center",
  rim: "notRim",
  notRim: "rim",
  self: "notSelf",
  notSelf: "self",
};

function negatePredicate(predicate: string): string | null {
  if (NEGATED[predicate]) return NEGATED[predicate];
  if (predicate.startsWith("tag=")) return `notTag=${predicate.slice("tag=".length)}`;
  if (predicate.startsWith("notTag=")) return `tag=${predicate.slice("notTag=".length)}`;
  if (predicate.startsWith("block=")) return `notBlock=${predicate.slice("block=".length)}`;
  if (predicate.startsWith("notBlock=")) return `block=${predicate.slice("notBlock=".length)}`;
  if (predicate.startsWith("fluidTag=")) return `notFluidTag=${predicate.slice("fluidTag=".length)}`;
  if (predicate.startsWith("notFluidTag=")) return `fluidTag=${predicate.slice("notFluidTag=".length)}`;
  if (predicate === "igniteOdds>0") return "igniteOdds=0";
  if (predicate === "igniteOdds=0") return "igniteOdds>0";
  if (predicate === "burnOdds>0") return "burnOdds=0";
  if (predicate === "burnOdds=0") return "burnOdds>0";
  if (predicate.startsWith("light")) {
    const operator = predicate.startsWith("light<=")
      ? ">"
      : predicate.startsWith("light>=")
        ? "<"
        : predicate.startsWith("light<")
          ? ">="
          : "<=";
    const value = predicate.replace(/^light(<=|>=|<|>)/, "");
    return `light${operator}${value}`;
  }
  return null;
}

import type Parser from "tree-sitter";

import { enumConstantNames } from "#core/classfile";
import {
  fieldName,
  getMethodArguments,
  nodeChildren,
  nodeField,
  nodeFieldText,
  nodeText,
  getNumberLiteral,
  parameterNames,
  parseJavaSource,
  stringValue,
  typeBaseName,
} from "#core/java";
import { printWarning } from "#core/log";
import type { ModuleContext } from "#core/pipeline/module";
import type { BlockCandidate } from "#features/blocks/types";

import { collisionScenario, type CollisionContextKind, type EntityProfile } from "./collision-context.ts";
import {
  block,
  box,
  column,
  cube,
  boxZ,
  empty,
  moveShape,
  applyMatrix,
  matrixForGroup,
  rotateAllAxis,
  rotateAttachFace,
  rotateHorizontalAxis,
  shapeJoin,
  shapeMax,
  shapeMin,
  shapeUnion,
  type BooleanOp,
  type VoxelShape,
} from "./shape.ts";
import { createSources } from "./sources.ts";
import {
  defaultState,
  type BlockStateValues,
  type ClassSources,
  type StateProperty,
  type StateSchema,
  stateKey,
} from "./state.ts";

export class UnsupportedShape extends Error {}

const BASE_BEHAVIOUR = "net/minecraft/world/level/block/state/BlockBehaviour";
const NATIVE_NAMESPACES = new Set([
  "Shapes",
  "Block",
  "Util",
  "Maps",
  "Map",
  "List",
  "Set",
  "Math",
  "IntStream",
  "Arrays",
  "Collections",
  "Objects",
  "Optional",
  "Stream",
]);

type Matrix = readonly [number, number, number, number, number, number, number, number, number];

interface EnumValue {
  kind: "enum";
  type: string;
  value: string;
}

interface RotationValue {
  kind: "rotation";
  matrix: Matrix;
}

interface IntStreamValue {
  kind: "intstream";
  values: number[];
}

interface VecValue {
  kind: "vec";
  x: number;
  y: number;
  z: number;
  locational?: boolean;
}

interface FunctionValue {
  kind: "function";
  params: string[];
  body: Parser.SyntaxNode;
  scope: Scope;
}

interface StateValue {
  kind: "state";
  values: Map<string, string>;
  schema: StateSchema;
}

interface PropertyRef {
  kind: "property";
  property: StateProperty;
}

interface EntryValue {
  kind: "entry";
  key: string;
  value: Value;
}

interface OptionalValue {
  kind: "optional";
  value: Value | null;
}

interface ContextValue {
  kind: "context";
}

interface EntityValue {
  kind: "entity";
  profile: EntityProfile;
}

interface ItemValue {
  kind: "item";
  profile: EntityProfile;
}

interface ItemStackValue {
  kind: "item_stack";
}

interface PlaceContextValue {
  kind: "place_context";
}

interface LevelValue {
  kind: "level";
}

interface PosValue {
  kind: "pos";
  x: number;
  y: number;
  z: number;
}

interface Instance {
  className: string;
  fields: Map<string, Value>;
}

type Value =
  | number
  | boolean
  | string
  | null
  | VoxelShape
  | Value[]
  | Map<string, Value>
  | EnumValue
  | RotationValue
  | VecValue
  | IntStreamValue
  | FunctionValue
  | StateValue
  | PropertyRef
  | EntryValue
  | OptionalValue
  | ContextValue
  | EntityValue
  | ItemValue
  | ItemStackValue
  | PlaceContextValue
  | LevelValue
  | PosValue
  | Instance;

interface Scope {
  vars: Map<string, Value>;
  instance?: Instance;
  staticClass?: string;
}

interface MethodDef {
  name: string;
  params: string[];
  body: Parser.SyntaxNode | null;
  isStatic: boolean;
}

interface ConstructorDef {
  params: string[];
  body: Parser.SyntaxNode;
}

interface ParsedClass {
  internalName: string;
  simpleName: string;
  superName: string | null;
  fields: Map<string, { name: string; initializer: Parser.SyntaxNode | null; isStatic: boolean }>;
  methods: Map<string, MethodDef[]>;
  constructors: ConstructorDef[];
  staticInitializers: Parser.SyntaxNode[];
}

interface SwitchParts {
  switchBlock: Parser.SyntaxNode | null;
  condition: Parser.SyntaxNode | null;
  synthetic: boolean;
  propertyInvocation: Parser.SyntaxNode | null;
  groups: Parser.SyntaxNode[];
  labels: WeakMap<Parser.SyntaxNode, Parser.SyntaxNode[]>;
}

const switchCache = new WeakMap<Parser.SyntaxNode, SwitchParts>();

/** The AST structure of a switch never changes, so it is derived once per node. */
function switchParts(node: Parser.SyntaxNode): SwitchParts {
  const cached = switchCache.get(node);
  if (cached) return cached;
  const condition = nodeField(node, "condition");
  const switchBlock = nodeChildren(node).find(child => child.type === "switch_block") ?? null;
  const parts: SwitchParts = {
    switchBlock,
    condition: condition ?? null,
    synthetic: condition?.text.includes("$SwitchMap$") ?? false,
    propertyInvocation:
      condition?.descendantsOfType("method_invocation").find(i => nodeFieldText(i, "name") === "getValue") ?? null,
    groups: switchBlock
      ? nodeChildren(switchBlock).filter(
          child => child.type === "switch_rule" || child.type === "switch_block_statement_group",
        )
      : [],
    labels: new WeakMap(),
  };
  switchCache.set(node, parts);
  return parts;
}

interface ClassShapeCache {
  /** Instance fields read by this class's shape methods, discovered as they are evaluated. */
  readFields: Set<string>;
  /** State properties read by this class's shape methods, discovered as they are evaluated. */
  readStates: Set<string>;
  /** Instance fingerprint -> method and state key -> shape. */
  entries: Map<string, Map<string, VoxelShape>>;
  /** Bumped when readFields grows, which invalidates memoized fingerprints. */
  version: number;
}

const MAX_FINGERPRINTS = 8;
const EMPTY_STATES: ReadonlySet<string> = new Set();
const MAX_FINGERPRINT_DEPTH = 16;

export class ShapeEvaluator {
  /** State properties read by evaluated shapes; callers can skip states that only differ in the rest. */
  readonly readStateProperties = new Set<string>();
  // Per evaluator (one per extraction), so a second version never reuses parsed classes or statics.
  private readonly classCache = new Map<string, ParsedClass | null>();
  private readonly staticCache = new Map<string, Map<string, Value>>();
  private readonly staticInProgress = new Set<string>();
  private readonly staticInitialized = new Set<string>();
  private readonly warned = new Set<string>();
  private readonly instances = new WeakMap<BlockCandidate, Map<string, Instance>>();
  /** Instances assigned to during evaluation; the next evaluation starts from a fresh one. */
  private readonly mutatedInstances = new WeakSet<Instance>();
  private readonly classShapeCaches = new Map<string, ClassShapeCache>();
  private readonly fingerprints = new WeakMap<Instance, { version: number; value: string | null }>();
  private readSink: Set<string> | null = null;
  private readInstance: Instance | null = null;
  private stateReadSink: Set<string> | null = null;
  private currentSchema: StateSchema | null = null;
  private currentCandidate: BlockCandidate | null = null;
  private collisionContext: CollisionContextKind = "above";
  private usedCollisionContext = false;
  private usedEntityContext = false;
  /** Builder replaceable flag for the state canBeReplaced() call, set during placement evaluation. */
  private builderReplaceable: boolean | null = null;
  /** Use Java short-circuit semantics while evaluating a placement predicate. */
  private shortCircuit = false;
  private readonly ctx: ModuleContext;
  private readonly sources: ClassSources;

  constructor(ctx: ModuleContext, sources: ClassSources) {
    this.ctx = ctx;
    this.sources = sources;
  }

  private warnOnce(key: string, message: string): void {
    if (this.warned.has(key)) return;
    this.warned.add(key);
    printWarning(message);
  }

  /** Clears the collision-context usage flags before a fresh evaluation pass. */
  // Called through the shape context; fallow cannot follow the returned evaluator type.
  // fallow-ignore-next-line unused-class-member
  resetCollisionContextUsage(): void {
    this.usedCollisionContext = false;
    this.usedEntityContext = false;
  }

  // Called through the shape context; fallow cannot follow the returned evaluator type.
  // fallow-ignore-next-line unused-class-member
  collisionContextUsage(): { positional: boolean; entity: boolean } {
    return { positional: this.usedCollisionContext, entity: this.usedEntityContext };
  }

  // Called through the shape context; fallow cannot follow the returned evaluator type.
  collisionShape(
    candidate: BlockCandidate,
    schema: StateSchema,
    state: BlockStateValues,
    context: CollisionContextKind = "above",
  ): VoxelShape {
    const previous = this.collisionContext;
    this.collisionContext = context;
    try {
      return this.shape(candidate, schema, state, "getCollisionShape");
    } finally {
      this.collisionContext = previous;
    }
  }

  shape(candidate: BlockCandidate, schema: StateSchema, state: BlockStateValues, methodName: string): VoxelShape {
    const internal = candidate.className ? this.sources.internalName(candidate.className) : undefined;
    if (!internal) return block();
    const found = this.findMethod(internal, methodName);
    if (!found) {
      this.warnMissingMethod(internal, methodName);
      return block();
    }

    const cache = this.classShapeCache(internal);
    const instance = this.withCandidate(candidate, () => this.instantiate(candidate, internal));
    const key = `${methodName}|${methodName === "getCollisionShape" ? this.collisionContext : ""}|${stateKey(state, schema.properties)}`;
    const before = this.fingerprint(instance, cache);
    if (before !== null) {
      const cached = cache.entries.get(before)?.get(key);
      if (cached) return cached;
    }

    const sink = new Set<string>();
    const stateSink = new Set<string>();
    const previousSink = this.readSink;
    const previousInstance = this.readInstance;
    const previousStateSink = this.stateReadSink;
    this.readSink = sink;
    this.readInstance = instance;
    this.stateReadSink = stateSink;
    let result: VoxelShape;
    try {
      result = this.withCandidate(candidate, () => this.evalShape(instance, found.method, schema, state));
    } finally {
      this.readSink = previousSink;
      this.readInstance = previousInstance;
      this.stateReadSink = previousStateSink;
    }
    if (previousSink) for (const name of sink) previousSink.add(name);
    for (const name of stateSink) cache.readStates.add(name);

    let grew = false;
    for (const name of sink) {
      if (cache.readFields.has(name)) continue;
      cache.readFields.add(name);
      grew = true;
    }
    const mutated = this.mutatedInstances.has(instance);
    if (grew) cache.version += 1;
    if (grew || mutated) cache.entries.clear();
    if (!mutated) {
      const after = grew || before === null ? this.fingerprint(instance, cache) : before;
      if (after !== null) {
        let byState = cache.entries.get(after);
        if (!byState) {
          byState = new Map();
          cache.entries.set(after, byState);
          if (cache.entries.size > MAX_FINGERPRINTS) {
            const oldest = cache.entries.keys().next().value;
            if (oldest !== undefined) cache.entries.delete(oldest);
          }
        }
        byState.set(key, result);
      }
    }
    return result;
  }

  private classShapeCache(internalName: string): ClassShapeCache {
    let cache = this.classShapeCaches.get(internalName);
    if (!cache) {
      cache = { readFields: new Set(), readStates: new Set(), entries: new Map(), version: 0 };
      this.classShapeCaches.set(internalName, cache);
    }
    return cache;
  }

  /** State properties this class's shapes read, valid even when later states hit the cache. */
  // Called through the shape context; fallow cannot follow the returned evaluator type.
  readStatePropertiesFor(candidate: BlockCandidate): ReadonlySet<string> {
    const internal = candidate.className ? this.sources.internalName(candidate.className) : undefined;
    if (!internal) return EMPTY_STATES;
    // Live set: it fills in as the first states of the class are evaluated.
    return this.classShapeCache(internal).readStates;
  }

  private recordFieldRead(instance: Instance, field: string): void {
    if (this.readSink && instance === this.readInstance) this.readSink.add(field);
  }

  /** Canonical digest of the instance fields a class's shapes read; null means "do not cache". */
  private fingerprint(instance: Instance, cache: ClassShapeCache): string | null {
    const cached = this.fingerprints.get(instance);
    if (cached && cached.version === cache.version) return cached.value;
    const value = computeFingerprint(instance, cache.readFields);
    this.fingerprints.set(instance, { version: cache.version, value });
    return value;
  }

  occlusionShape(
    candidate: BlockCandidate,
    schema: StateSchema,
    state: BlockStateValues,
    /** Already-computed `getShape` result, used when the class keeps the default occlusion shape. */
    renderShape?: VoxelShape,
  ): VoxelShape {
    const internal = candidate.className ? this.sources.internalName(candidate.className) : undefined;
    if (!internal) return block();
    const found = this.findMethod(internal, "getOcclusionShape");
    if (found && found.owner !== BASE_BEHAVIOUR) {
      return this.withCandidate(candidate, () =>
        this.evalShape(this.instantiate(candidate, internal), found.method, schema, state),
      );
    }
    return renderShape ?? this.shape(candidate, schema, state, "getShape");
  }

  numberMethod(
    candidate: BlockCandidate,
    schema: StateSchema,
    state: BlockStateValues,
    methodName: string,
  ): number | null {
    const result = this.evalStateMethod(candidate, schema, state, methodName);
    return typeof result === "number" ? result : null;
  }

  /** Evaluates a boolean method for one state, also reporting the state properties it read. */
  booleanMethod(
    candidate: BlockCandidate,
    schema: StateSchema,
    state: BlockStateValues,
    methodName: string,
  ): { value: boolean; reads: Set<string> } | null {
    const reads = new Set<string>();
    const result = this.evalStateMethod(candidate, schema, state, methodName, reads);
    return typeof result === "boolean" ? { value: result, reads } : null;
  }

  /**
   * Evaluates a `canBeReplaced(state, context)` override for a different block placed into
   * the same position: no secondary use, no clicked-block replacement, item is not this block.
   */
  placementBooleanMethod(
    candidate: BlockCandidate,
    schema: StateSchema,
    state: BlockStateValues,
    methodName: string,
    builderReplaceable: boolean,
  ): { value: boolean; reads: Set<string> } | null {
    const reads = new Set<string>();
    const result = this.evalPlacementMethod(candidate, schema, state, methodName, reads, builderReplaceable);
    return typeof result === "boolean" ? { value: result, reads } : null;
  }

  private prepareStateCall(
    candidate: BlockCandidate,
    schema: StateSchema,
    state: BlockStateValues,
    methodName: string,
  ): { found: { method: MethodDef; owner: string }; instance: Instance; stateValue: StateValue } | null {
    const internal = candidate.className ? this.sources.internalName(candidate.className) : undefined;
    if (!internal) return null;
    const found = this.findMethod(internal, methodName);
    if (!found) {
      this.warnMissingMethod(internal, methodName);
      return null;
    }
    if (found.owner === BASE_BEHAVIOUR) return null;

    this.currentSchema = schema;
    return {
      found,
      instance: this.instantiate(candidate, internal),
      stateValue: { kind: "state", values: state.values, schema },
    };
  }

  private evalPlacementMethod(
    candidate: BlockCandidate,
    schema: StateSchema,
    state: BlockStateValues,
    methodName: string,
    stateReadSink: Set<string>,
    builderReplaceable: boolean,
  ): Value | null {
    const prepared = this.prepareStateCall(candidate, schema, state, methodName);
    if (!prepared) return null;
    const { found, instance, stateValue } = prepared;
    const placeContext: PlaceContextValue = { kind: "place_context" };
    this.builderReplaceable = builderReplaceable;
    this.shortCircuit = true;
    const previousSink = this.stateReadSink;
    this.stateReadSink = stateReadSink;
    try {
      const debugResult = this.withCandidate(candidate, () =>
        this.evalMethod(instance, found.method, [stateValue, placeContext], {
          vars: new Map<string, Value>([
            ["state", stateValue],
            ["context", placeContext],
            ["level", levelValue()],
            ["pos", posValue()],
          ]),
          instance,
        }),
      );
      return debugResult;
    } finally {
      this.stateReadSink = previousSink;
      this.builderReplaceable = null;
      this.shortCircuit = false;
    }
  }

  private evalStateMethod(
    candidate: BlockCandidate,
    schema: StateSchema,
    state: BlockStateValues,
    methodName: string,
    stateReadSink?: Set<string>,
  ): Value | null {
    const prepared = this.prepareStateCall(candidate, schema, state, methodName);
    if (!prepared) return null;
    const { found, instance, stateValue } = prepared;
    const previousSink = this.stateReadSink;
    if (stateReadSink) this.stateReadSink = stateReadSink;
    try {
      return this.withCandidate(candidate, () =>
        this.evalMethod(instance, found.method, [stateValue, levelValue(), posValue(), contextValue()], {
          vars: new Map<string, Value>([
            ["state", stateValue],
            ["level", levelValue()],
            ["pos", posValue()],
            ["context", contextValue()],
          ]),
          instance,
        }),
      );
    } finally {
      this.stateReadSink = previousSink;
    }
  }

  private withCandidate<T>(candidate: BlockCandidate, evaluate: () => T): T {
    const previous = this.currentCandidate;
    this.currentCandidate = candidate;
    try {
      return evaluate();
    } finally {
      this.currentCandidate = previous;
    }
  }

  private evalShape(instance: Instance, method: MethodDef, schema: StateSchema, state: BlockStateValues): VoxelShape {
    this.currentSchema = schema;
    const stateValue: StateValue = { kind: "state", values: state.values, schema };
    const vars = new Map<string, Value>([
      ["state", stateValue],
      ["level", levelValue()],
      ["pos", posValue()],
      ["context", contextValue()],
    ]);
    const scope: Scope = { vars, instance };

    const result = this.evalMethod(instance, method, [stateValue, levelValue(), posValue(), contextValue()], scope);
    if (!isShape(result)) throw new UnsupportedShape(`shape method did not return a VoxelShape`);
    return result;
  }

  private instantiate(candidate: BlockCandidate, internalName: string): Instance {
    // Construction is deterministic for a given block, so one instance serves every state.
    let byClass = this.instances.get(candidate);
    const cached = byClass?.get(internalName);
    if (cached && !this.mutatedInstances.has(cached)) return cached;
    const instance = this.construct(internalName, this.constructorArgs(candidate));
    this.mutatedInstances.delete(instance);
    byClass ??= new Map();
    byClass.set(internalName, instance);
    this.instances.set(candidate, byClass);
    return instance;
  }

  private constructorArgs(candidate: BlockCandidate): Value[] {
    const className = candidate.className;
    if (!className) return [];
    for (const creation of candidate.field.descendantsOfType("object_creation_expression")) {
      const type = nodeField(creation, "type");
      if (!type || typeBaseName(type) !== className) continue;
      return getMethodArguments(creation).map(arg => {
        try {
          return this.evalExpression(arg, { vars: new Map() });
        } catch {
          return null;
        }
      });
    }
    return [];
  }

  private construct(internalName: string, args: Value[]): Instance {
    const parsed = this.getClass(internalName);
    if (!parsed) return { className: internalName, fields: new Map() };
    const instance: Instance = { className: internalName, fields: new Map() };

    const constructor = parsed.constructors.find(c => c.params.length === args.length) ?? parsed.constructors[0];
    if (constructor) {
      const constructorScope: Scope = { vars: bindParams(constructor.params, args), instance };
      const superCall = findSuperCall(constructor.body);
      if (superCall) {
        const superArgs = getMethodArguments(superCall).map((arg, index) => {
          try {
            return this.evalExpression(arg, constructorScope);
          } catch {
            return args[index] ?? null;
          }
        });
        const superName = parsed.superName;
        if (superName && !superName.includes("java/")) {
          const superInstance = this.construct(superName, superArgs);
          for (const [key, value] of superInstance.fields) instance.fields.set(key, value);
        }
      }
      this.initInstanceFields(parsed, instance);
      this.evalReturns(constructor.body, { vars: bindParams(constructor.params, args), instance });
    } else {
      this.initInstanceFields(parsed, instance);
    }
    // The evaluator has no real Properties object; collision is only evaluated for blocks that have it.
    if (instance.fields.get("hasCollision") === null || instance.fields.get("hasCollision") === undefined) {
      instance.fields.set("hasCollision", true);
    }
    return instance;
  }

  private initInstanceFields(parsed: ParsedClass, instance: Instance): void {
    for (const field of parsed.fields.values()) {
      if (field.isStatic || !field.initializer || instance.fields.has(field.name)) continue;
      try {
        instance.fields.set(field.name, this.evalExpression(field.initializer, { vars: new Map(), instance }));
      } catch {
        // Field initializers that depend on constructor arguments are set by the constructor.
      }
    }
  }

  /** Warns only when the class chain really overrides the method above BlockBehaviour. */
  private warnMissingMethod(internalName: string, methodName: string): void {
    let current: string | null = internalName;
    while (current) {
      const header = this.sources.header(current);
      if (!header) return;
      if (current !== BASE_BEHAVIOUR && header.methodNames.has(methodName)) {
        const simpleName = internalName.split("/").pop() ?? internalName;
        this.warnOnce(
          `${internalName}:${methodName}`,
          `shape evaluator: ${simpleName} declares ${methodName}, but its source or method is missing; using the default`,
        );
        return;
      }
      current = header.superClass;
    }
  }

  private findMethod(internalName: string, methodName: string): { method: MethodDef; owner: string } | null {
    let current: string | null = internalName;
    while (current) {
      const parsed = this.getClass(current);
      if (!parsed) return null;
      const method = parsed.methods.get(methodName)?.[0];
      if (method) return { method, owner: current };
      current = parsed.superName;
    }
    return null;
  }

  private findMethodByArity(
    parsed: ParsedClass | null | undefined,
    name: string,
    arity: number,
  ): MethodDef | undefined {
    return parsed?.methods.get(name)?.find(method => method.params.length === arity) ?? parsed?.methods.get(name)?.[0];
  }

  private getClass(internalName: string): ParsedClass | null {
    if (this.classCache.has(internalName)) return this.classCache.get(internalName) ?? null;
    const source = this.sources.source(internalName);
    if (!source) {
      this.classCache.set(internalName, null);
      return null;
    }
    const tree = parseJavaSource(source);
    const declaration = tree.rootNode.descendantsOfType("class_declaration")[0];
    if (!declaration) {
      this.classCache.set(internalName, null);
      return null;
    }
    const simpleName = nodeFieldText(declaration, "name") ?? internalName.split("/").pop() ?? internalName;
    const superNode = nodeField(declaration, "superclass")?.namedChildren[0];
    const superName = superNode ? (this.sources.internalName(typeBaseName(superNode), internalName) ?? null) : null;
    const fields = new Map<string, { name: string; initializer: Parser.SyntaxNode | null; isStatic: boolean }>();
    const methods = new Map<string, MethodDef[]>();
    const constructors: ConstructorDef[] = [];
    const staticInitializers: Parser.SyntaxNode[] = [];

    const members = nodeField(declaration, "body")?.namedChildren ?? [];
    for (const member of members) {
      if (member.type === "field_declaration") {
        const isStatic = nodeChildren(member).some(c => c.type === "modifiers" && nodeText(c).includes("static"));
        for (const declarator of nodeChildren(member).filter(c => c.type === "variable_declarator")) {
          const name = nodeFieldText(declarator, "name");
          if (!name) continue;
          fields.set(name, { name, initializer: nodeField(declarator, "value"), isStatic });
        }
      } else if (member.type === "method_declaration") {
        const name = nodeFieldText(member, "name");
        if (!name) continue;
        const params = parameterNames(member);
        const def: MethodDef = {
          name,
          params,
          body: nodeField(member, "body"),
          isStatic: nodeChildren(member).some(c => c.type === "modifiers" && nodeText(c).includes("static")),
        };
        const list = methods.get(name) ?? [];
        list.push(def);
        methods.set(name, list);
      } else if (member.type === "constructor_declaration") {
        const body = nodeField(member, "body");
        if (body) constructors.push({ params: parameterNames(member), body });
      } else if (member.type === "static_initializer") {
        const body = nodeChildren(member).find(child => child.type === "block");
        if (body) staticInitializers.push(body);
      }
    }

    const parsed: ParsedClass = {
      internalName,
      simpleName,
      superName,
      fields,
      methods,
      constructors,
      staticInitializers,
    };
    this.classCache.set(internalName, parsed);
    return parsed;
  }

  private evalMethod(instance: Instance, method: MethodDef, args: Value[], outerScope: Scope): Value {
    if (!method.body) return null;
    const scope: Scope = {
      vars: new Map(outerScope.vars),
      instance: method.isStatic ? outerScope.instance : instance,
      staticClass: outerScope.staticClass,
    };
    for (let i = 0; i < method.params.length; i++) scope.vars.set(method.params[i]!, args[i] ?? null);
    const result = this.evalReturns(method.body, scope);
    return result === undefined ? null : result;
  }

  private evalReturns(node: Parser.SyntaxNode, scope: Scope): Value | undefined {
    for (const statement of nodeChildren(node)) {
      const result = this.execStatement(statement, scope);
      if (result !== undefined) return result;
    }
    return undefined;
  }

  /** Returns `undefined` when no return happened. */
  private execStatement(node: Parser.SyntaxNode, scope: Scope): Value | undefined {
    switch (node.type) {
      case "block":
      case "constructor_body":
        return this.evalReturns(node, scope);
      case "return_statement": {
        const expression = nodeChildren(node)[0];
        const result = expression ? this.evalExpression(expression, scope) : null;
        return result;
      }
      case "local_variable_declaration": {
        for (const declarator of nodeChildren(node).filter(c => c.type === "variable_declarator")) {
          const name = nodeFieldText(declarator, "name");
          if (!name) continue;
          const value = nodeField(declarator, "value");
          const evaluated = value ? this.evalExpression(value, scope) : null;
          scope.vars.set(name, evaluated);
        }
        return undefined;
      }
      case "expression_statement": {
        const expression = nodeChildren(node)[0];
        if (expression) this.evalExpression(expression, scope);
        return undefined;
      }
      case "if_statement": {
        const condition = nodeField(node, "condition");
        const consequence = nodeField(node, "consequence");
        const alternative = nodeField(node, "alternative");
        if (condition && this.truthy(this.evalExpression(condition, scope))) {
          return consequence ? this.execStatement(consequence, scope) : undefined;
        }
        return alternative ? this.execStatement(alternative, scope) : undefined;
      }
      case "switch_statement":
      case "switch_expression": {
        const result = this.evalSwitch(node, scope);
        return result === undefined ? undefined : result;
      }
      case "enhanced_for_statement":
        return this.execEnhancedFor(node, scope);
      case "for_statement":
        return this.execFor(node, scope);
      case "throw_statement":
      case "explicit_constructor_invocation":
        return undefined;
      case "line_comment":
      case "block_comment":
        return undefined;
      default:
        throw new UnsupportedShape(`unsupported statement ${node.type}: ${nodeText(node).slice(0, 80)}`);
    }
  }

  private execEnhancedFor(node: Parser.SyntaxNode, scope: Scope): Value | undefined {
    const name = nodeFieldText(node, "name");
    const value = nodeField(node, "value");
    const body = nodeField(node, "body");
    if (!name || !value || !body) return undefined;
    const iterable = this.evalExpression(value, scope);
    if (Array.isArray(iterable)) {
      for (const item of iterable) {
        scope.vars.set(name, item);
        const result = this.execStatement(body, scope);
        if (result !== undefined) return result;
      }
      return undefined;
    }
    if (iterable instanceof Map) {
      for (const [key, entry] of iterable) {
        scope.vars.set(name, { kind: "entry", key, value: entry } satisfies EntryValue);
        const result = this.execStatement(body, scope);
        if (result !== undefined) return result;
      }
      return undefined;
    }
    throw new UnsupportedShape(`unsupported enhanced for: ${nodeText(value).slice(0, 80)}`);
  }

  private execFor(node: Parser.SyntaxNode, scope: Scope): Value | undefined {
    const init = nodeField(node, "init");
    const condition = nodeField(node, "condition");
    const update = nodeField(node, "update");
    const body = nodeField(node, "body");
    if (init) {
      if (init.type === "local_variable_declaration") this.execStatement(init, scope);
      else this.evalExpression(init, scope);
    }
    for (let iteration = 0; iteration < 1000; iteration++) {
      if (condition && !this.truthy(this.evalExpression(condition, scope))) return undefined;
      if (body) {
        const result = this.execStatement(body, scope);
        if (result !== undefined) return result;
      }
      if (update) this.evalExpression(update, scope);
      if (!condition) return undefined;
    }
    throw new UnsupportedShape(`for loop exceeded 1000 iterations: ${nodeText(node).slice(0, 80)}`);
  }

  private evalExpression(node: Parser.SyntaxNode, scope: Scope): Value {
    switch (node.type) {
      case "decimal_integer_literal":
      case "decimal_floating_point_literal":
      case "hex_integer_literal":
      case "binary_integer_literal":
      case "octal_integer_literal":
        return getNumberLiteral(node) ?? 0;
      case "true":
        return true;
      case "false":
        return false;
      case "null_literal":
        return null;
      case "string_literal":
        return stringValue(node) ?? "";
      case "identifier":
        return this.lookup(nodeText(node), scope);
      case "this":
        return scope.instance ?? null;
      case "parenthesized_expression": {
        const first = nodeChildren(node)[0];
        return first ? this.evalExpression(first, scope) : null;
      }
      case "cast_expression": {
        const value = nodeField(node, "value");
        return value ? this.evalExpression(value, scope) : null;
      }
      case "field_access":
        return this.evalFieldAccess(node, scope);
      case "method_invocation":
        return this.evalMethodInvocation(node, scope);
      case "assignment_expression":
        return this.evalAssignment(node, scope);
      case "update_expression": {
        const operand = nodeField(node, "operand") ?? nodeChildren(node)[0];
        if (!operand) return null;
        const text = nodeText(node).trim();
        const delta = text.startsWith("++") || text.endsWith("++") ? 1 : -1;
        const value = Number(this.evalExpression(operand, scope)) + delta;
        if (operand.type === "identifier") scope.vars.set(nodeText(operand), value);
        else if (operand.type === "field_access") {
          const object = nodeFieldText(operand, "object");
          const field = nodeFieldText(operand, "field");
          if (field && (object === "this" || !object) && scope.instance) {
            scope.instance.fields.set(field, value);
            this.mutatedInstances.add(scope.instance);
          }
        }
        return value;
      }
      case "binary_expression":
        return this.evalBinary(node, scope);
      case "unary_expression":
        return this.evalUnary(node, scope);
      case "ternary_expression": {
        const condition = nodeField(node, "condition");
        const consequence = nodeField(node, "consequence");
        const alternative = nodeField(node, "alternative");
        return condition && this.truthy(this.evalExpression(condition, scope))
          ? consequence
            ? this.evalExpression(consequence, scope)
            : null
          : alternative
            ? this.evalExpression(alternative, scope)
            : null;
      }
      case "switch_expression":
        return this.evalSwitch(node, scope) ?? null;
      case "array_access": {
        const array = nodeField(node, "array");
        const index = nodeField(node, "index");
        const collection = array ? this.evalExpression(array, scope) : null;
        const at = index ? this.evalExpression(index, scope) : null;
        if (Array.isArray(collection) && typeof at === "number") return collection[at] ?? null;
        if (collection instanceof Map && at !== null) return collection.get(valueKey(at)) ?? null;
        return null;
      }
      case "array_creation_expression": {
        const size = nodeField(node, "dimensions")?.namedChildren[0];
        const initializer = node.descendantsOfType("array_initializer")[0];
        if (initializer) {
          return nodeChildren(initializer).map(child => this.evalExpression(child, scope));
        }
        if (size) {
          const length = this.evalExpression(size, scope);
          return typeof length === "number" ? Array.from({ length }, () => null) : [];
        }
        return [];
      }
      case "object_creation_expression":
        return this.evalObjectCreation(node, scope);
      case "lambda_expression": {
        const paramsNode = nodeField(node, "parameters");
        const params = paramsNode
          ? paramsNode.type === "identifier"
            ? [nodeText(paramsNode)]
            : nodeChildren(paramsNode).map(c => nodeFieldText(c, "name") ?? nodeText(c))
          : [];
        const body = nodeField(node, "body");
        return body ? ({ kind: "function", params, body, scope } satisfies FunctionValue) : null;
      }
      case "method_reference":
        return node.firstChild?.text ?? null;
      case "instanceof_expression": {
        const leftNode = nodeField(node, "left");
        const right = nodeFieldText(node, "right") ?? "";
        const boundName = nodeFieldText(node, "name");
        const left = leftNode ? this.evalExpression(leftNode, scope) : null;
        let result = false;

        if (left && typeof left === "object" && "kind" in left) {
          if (left.kind === "context" && right.endsWith("EntityCollisionContext")) {
            this.usedEntityContext = true;
            const scenario = collisionScenario(this.collisionContext);
            result = scenario.entityContext ?? scenario.entity !== null;
          } else if (left.kind === "entity") {
            if (right.endsWith("FallingBlockEntity")) result = left.profile.fallingBlock;
            else if (right.endsWith("LivingEntity")) result = left.profile.living;
            else if (right.endsWith("Entity")) result = true;
          }
        }

        if (result && boundName) scope.vars.set(boundName, left);
        return result;
      }
      case "formal_parameter":
        return null;
      default:
        throw new UnsupportedShape(`unsupported expression ${node.type}: ${nodeText(node).slice(0, 80)}`);
    }
  }

  private lookup(name: string, scope: Scope): Value {
    if (scope.vars.has(name)) return scope.vars.get(name) ?? null;
    if (scope.instance?.fields.has(name)) {
      this.recordFieldRead(scope.instance, name);
      return scope.instance.fields.get(name) ?? null;
    }
    if (scope.instance) {
      const staticValue = this.evalStaticField(scope.instance.className, name);
      if (staticValue !== undefined) return staticValue;
    }
    if (scope.staticClass) {
      const staticValue = this.evalStaticField(scope.staticClass, name);
      if (staticValue !== undefined) return staticValue;
    }
    return null;
  }

  private evalFieldAccess(node: Parser.SyntaxNode, scope: Scope): Value {
    const objectNode = nodeField(node, "object");
    const field = nodeFieldText(node, "field");
    if (!objectNode || !field) return null;
    const objectText = nodeText(objectNode);

    if (objectText === "this" && scope.instance?.fields.has(field)) {
      this.recordFieldRead(scope.instance, field);
      return scope.instance.fields.get(field) ?? null;
    }
    if (objectText === "this") {
      const value = scope.instance ? this.evalStaticField(scope.instance.className, field) : undefined;
      if (value !== undefined) return value;
    }

    const enumValue = this.enumField(objectText, field, this.sourceContext(scope));
    if (enumValue) return enumValue;

    const object = this.evalExpression(objectNode, scope);
    if (object && typeof object === "object" && "kind" in object) {
      if (object.kind === "entity" && field === "fallDistance") return object.profile.fallDistance;
    }
    if (Array.isArray(object) && field === "length") return object.length;
    if (object instanceof Map) return object.get(field.toLowerCase()) ?? null;
    if (object && typeof object === "object" && "kind" in object && object.kind === "entry") {
      return (object as unknown as { value: Value }).value;
    }

    const internal = this.sources.internalName(objectText, this.sourceContext(scope));
    if (internal) {
      const value = this.evalStaticField(internal, field);
      if (value !== undefined) return value;
    }
    return null;
  }

  private sourceContext(scope: Scope): string | undefined {
    return scope.instance?.className ?? scope.staticClass;
  }

  private enumField(objectName: string, field: string, from?: string): Value | null {
    if (objectName === "OctahedralGroup") {
      return { kind: "rotation", matrix: matrixForGroup(field) };
    }
    if (objectName === "BooleanOp") {
      return normalizeBooleanOp(field);
    }
    if (objectName === "Math") {
      if (field === "PI") return Math.PI;
      if (field === "E") return Math.E;
      return null;
    }
    if (objectName === "Integer" || objectName === "Double") return null;
    if (/^[A-Z]/.test(objectName)) {
      const type = this.sources.internalName(objectName, from) ?? objectName;
      return { kind: "enum", type, value: field.toLowerCase() };
    }
    return null;
  }

  private evalStaticField(className: string, fieldKey: string): Value | undefined {
    if (fieldKey === "PROPERTY_BY_DIRECTION") {
      return new Map<string, Value>([
        ["north", "NORTH"],
        ["east", "EAST"],
        ["south", "SOUTH"],
        ["west", "WEST"],
      ]);
    }
    const key = `${className}:${fieldKey}`;
    let cache = this.staticCache.get(className);
    if (cache?.has(fieldKey)) return cache.get(fieldKey);
    if (this.staticInProgress.has(key)) return null;
    this.staticInProgress.add(key);
    try {
      let current: string | null = className;
      while (current) {
        const parsed = this.getClass(current);
        if (!parsed) break;
        const field = parsed.fields.get(fieldKey);
        if (field && field.isStatic) {
          const value = field.initializer
            ? this.evalExpression(field.initializer, { vars: new Map(), staticClass: current })
            : null;
          if (!cache) {
            cache = new Map();
            this.staticCache.set(className, cache);
          }
          cache.set(fieldKey, value);
          this.runStaticInitializers(current);
          return value;
        }
        current = parsed.superName;
      }
      return undefined;
    } finally {
      this.staticInProgress.delete(key);
    }
  }

  private runStaticInitializers(className: string): void {
    if (this.staticInitialized.has(className)) return;
    this.staticInitialized.add(className);
    const parsed = this.getClass(className);
    if (!parsed) return;
    for (const body of parsed.staticInitializers) {
      this.evalReturns(body, { vars: new Map(), staticClass: className });
    }
  }

  private evalAssignment(node: Parser.SyntaxNode, scope: Scope): Value {
    const left = nodeField(node, "left");
    const right = nodeField(node, "right");
    const value = right ? this.evalExpression(right, scope) : null;
    if (!left) return value;
    if (left.type === "identifier") {
      scope.vars.set(nodeText(left), value);
      return value;
    }
    if (left.type === "field_access") {
      const object = nodeFieldText(left, "object");
      const field = nodeFieldText(left, "field");
      if (field && (object === "this" || !object)) {
        if (scope.instance) {
          scope.instance.fields.set(field, value);
          this.mutatedInstances.add(scope.instance);
        }
      } else if (field && object) {
        const internal = this.sources.internalName(object, this.sourceContext(scope));
        if (internal) {
          const cache = this.staticCache.get(internal) ?? new Map<string, Value>();
          cache.set(field, value);
          this.staticCache.set(internal, cache);
        }
      }
    }
    if (left.type === "array_access") {
      const arrayNode = nodeField(left, "array");
      const indexNode = nodeField(left, "index");
      const array = arrayNode ? this.evalExpression(arrayNode, scope) : null;
      const index = indexNode ? this.evalExpression(indexNode, scope) : null;
      if (Array.isArray(array) && typeof index === "number") array[index] = value;
      else if (array instanceof Map && index !== null) array.set(valueKey(index), value);
    }
    return value;
  }

  private truthy(value: Value): boolean {
    return Boolean(value);
  }

  private evalBinary(node: Parser.SyntaxNode, scope: Scope): Value {
    const left = nodeField(node, "left");
    const right = nodeField(node, "right");
    const operatorNode = node.child(1);
    const operator = operatorNode ? nodeText(operatorNode) : "";
    const a = left ? this.evalExpression(left, scope) : null;
    if (this.shortCircuit && operator === "&&" && !this.truthy(a)) return false;
    if (this.shortCircuit && operator === "||" && this.truthy(a)) return true;
    const b = right ? this.evalExpression(right, scope) : null;

    if (operator === "&&") return this.truthy(a) && this.truthy(b);
    if (operator === "||") return this.truthy(a) || this.truthy(b);
    if (operator === "==") return valueKey(a) === valueKey(b);
    if (operator === "!=") return valueKey(a) !== valueKey(b);

    if (typeof a === "number" && typeof b === "number") {
      switch (operator) {
        case "+":
          return a + b;
        case "-":
          return a - b;
        case "*":
          return a * b;
        case "/":
          return b === 0 ? 0 : a / b;
        case "%":
          return b === 0 ? 0 : a % b;
        case "<":
          return a < b;
        case ">":
          return a > b;
        case "<=":
          return a <= b;
        case ">=":
          return a >= b;
        case "&":
          return a & b;
        case "|":
          return a | b;
        case "^":
          return a ^ b;
        case "<<":
          return a << b;
        case ">>":
          return a >> b;
        case ">>>":
          return a >>> b;
        default:
          return null;
      }
    }
    if (operator === "+" && typeof a === "string") return a + String(b);
    return null;
  }

  private evalUnary(node: Parser.SyntaxNode, scope: Scope): Value {
    const operatorNode = node.child(0);
    const operandNode = node.child(1);
    const operator = operatorNode ? nodeText(operatorNode) : "";
    const operand = operandNode ? this.evalExpression(operandNode, scope) : null;
    if (operator === "!") return !this.truthy(operand);
    if (typeof operand === "number") {
      if (operator === "-") return -operand;
      if (operator === "+") return operand;
    }
    return null;
  }

  private evalMethodInvocation(node: Parser.SyntaxNode, scope: Scope): Value {
    const objectNode = nodeField(node, "object");
    const name = nodeFieldText(node, "name") ?? "";
    const args = getMethodArguments(node);
    const values = args.map(arg => {
      try {
        return this.evalExpression(arg, scope);
      } catch {
        return null;
      }
    });

    if (objectNode && nodeText(objectNode) === "super") {
      return this.evalSuperMethod(name, values, scope);
    }

    if (name === "getShapeForEachState") {
      return values[0] ?? null;
    }
    if (name === "defaultBlockState") {
      return this.defaultStateValue();
    }
    if (name === "registerDefaultState") {
      return null;
    }
    // The synthetic placement context represents a different block, so asItem never matches.
    if (name === "asItem") return "this_item";

    if (objectNode) {
      const objectText = nodeText(objectNode);
      if (/^[A-Z]/.test(objectText) && !objectText.startsWith("this")) {
        const native = this.nativeStaticCall(objectText, name, args, values, scope);
        if (native !== NO_VALUE) return native;
        const internal = this.sources.internalName(objectText, this.sourceContext(scope));
        if (internal) {
          const parsed = this.getClass(internal);
          const method = this.findMethodByArity(parsed, name, values.length);
          if (method) {
            const instance = this.construct(internal, []);
            return this.evalMethod(instance, method, values, { ...scope, staticClass: internal });
          }
        }
      }
    }

    const object = objectNode ? this.evalExpression(objectNode, scope) : null;
    const native = this.nativeValueCall(object, name, args, values, scope);
    if (native !== NO_VALUE) return native;

    if (object && typeof object === "object" && "kind" in object) {
      if (object.kind === "state") return this.stateMethod(object, name, args, values, scope);
      if (object.kind === "entity") return this.entityMethod(object, name, values);
      if (object.kind === "item") return this.itemMethod(object, name, values);
      if (object.kind === "function") return this.applyFunction(object, values);
      if (object.kind === "context") return this.contextMethod(name, values);
      if (object.kind === "place_context") return this.placeContextMethod(name, values);
      if (object.kind === "item_stack") return this.itemStackMethod(name, values);
      if (object.kind === "level") return this.levelMethod(name, values);
      if (object.kind === "pos") return this.posMethod(object, name, values);
      if (object.kind === "rotation" && name === "compose") {
        const other = values[0];
        if (other && typeof other === "object" && "kind" in other && other.kind === "rotation") {
          return { kind: "rotation", matrix: composeMatrix(object.matrix, other.matrix) };
        }
      }
      if (object.kind === "intstream") {
        if (
          name === "mapToObj" &&
          values[0] &&
          typeof values[0] === "object" &&
          "kind" in values[0] &&
          values[0].kind === "function"
        ) {
          return object.values.map(value => this.applyFunction(values[0] as FunctionValue, [value]));
        }
        if (name === "toList" || name === "boxed") return object.values;
      }
      if (object.kind === "enum") return this.enumMethod(object, name);
      if (object.kind === "entry") {
        if (name === "getKey") return object.key;
        if (name === "getValue") return object.value;
      }
      if (object.kind === "optional") {
        if (name === "isPresent") return object.value !== null;
        if (name === "isEmpty") return object.value === null;
        if (name === "get") return object.value;
        if (name === "orElse") return object.value ?? values[0] ?? null;
        if (name === "orElseGet") {
          const fn = values[0];
          if (object.value !== null) return object.value;
          if (fn && typeof fn === "object" && "kind" in fn && fn.kind === "function") {
            return this.applyFunction(fn, []);
          }
          return null;
        }
        if (name === "map") {
          if (object.value === null) return object;
          const fn = values[0];
          if (fn && typeof fn === "object" && "kind" in fn && fn.kind === "function") {
            return { kind: "optional", value: this.applyFunction(fn, [object.value]) } satisfies OptionalValue;
          }
          return object;
        }
        if (name === "filter") {
          if (object.value === null) return object;
          const fn = values[0];
          if (fn && typeof fn === "object" && "kind" in fn && fn.kind === "function") {
            return this.truthy(this.applyFunction(fn, [object.value]))
              ? object
              : ({ kind: "optional", value: null } satisfies OptionalValue);
          }
          return object;
        }
      }
    }

    if (object instanceof Map) {
      if (name === "get") {
        return values[0] !== undefined ? (object.get(valueKey(values[0])) ?? null) : null;
      }
      if (name === "put" || name === "putIfAbsent") {
        const key = valueKey(values[0] ?? null);
        if (name === "putIfAbsent" && object.has(key)) return object.get(key) ?? null;
        const previous = object.get(key) ?? null;
        object.set(key, values[1] ?? null);
        return previous;
      }
      if (name === "getOrDefault") {
        const key = valueKey(values[0] ?? null);
        return object.has(key) ? (object.get(key) ?? null) : (values[1] ?? null);
      }
      if (name === "containsKey") return object.has(valueKey(values[0] ?? null));
      if (name === "entrySet") return object;
      if (name === "stream") {
        return [...object].map(([key, value]) => ({ kind: "entry", key, value }) satisfies EntryValue);
      }
      if (name === "keySet") return [...object.keys()];
      if (name === "values") return [...object.values()];
      if (name === "size") return object.size;
      if (name === "isEmpty") return object.size === 0;
      if (name === "remove") return object.delete(valueKey(values[0] ?? null));
      if (name === "clear") {
        object.clear();
        return null;
      }
    }
    if (Array.isArray(object)) {
      if (name === "length" || name === "size") return object.length;
      if (name === "stream") return object;
      if (name === "collect") {
        const collector = args[0];
        // shortcut: only Collectors.toMap with Entry::getValue; extend if another collector reaches a shape method.
        if (collector?.type === "method_invocation" && nodeFieldText(collector, "name") === "toMap") {
          const [keyNode, valueNode] = getMethodArguments(collector);
          const keyFunction = keyNode ? this.evalExpression(keyNode, scope) : null;
          const result = new Map<string, Value>();
          for (const item of object) {
            const key =
              keyFunction && typeof keyFunction === "object" && "kind" in keyFunction && keyFunction.kind === "function"
                ? this.applyFunction(keyFunction, [item])
                : null;
            const value =
              valueNode?.text.endsWith("getValue") &&
              item &&
              typeof item === "object" &&
              "kind" in item &&
              item.kind === "entry"
                ? item.value
                : item;
            result.set(valueKey(key), value);
          }
          return result;
        }
      }
      if (name === "reduce") {
        const initial = values[0] ?? null;
        const reducer = args[1];
        const reducerMethod = reducer?.type === "method_reference" ? nodeChildren(reducer)[1]?.text : undefined;
        if (reducerMethod === "or") {
          let result = initial;
          for (const item of object) {
            if (!isShape(result) || !isShape(item)) {
              throw new UnsupportedShape("Shapes.or received a non-shape");
            }
            result = shapeUnion(result, item);
          }
          return result;
        }
        const fn = values[1];
        if (fn && typeof fn === "object" && "kind" in fn && fn.kind === "function") {
          let result = initial;
          for (const item of object) result = this.applyFunction(fn, [result, item]);
          return result;
        }
        return initial ?? null;
      }
      if (name === "get") return typeof values[0] === "number" ? (object[values[0]] ?? null) : null;
      if (name === "getFirst") return object[0] ?? null;
      if (name === "getLast") return object[object.length - 1] ?? null;
      if (name === "isEmpty") return object.length === 0;
      if (name === "contains") return object.some(item => valueKey(item) === valueKey(values[0] ?? null));
      if (name === "add") {
        object.push(values[0] ?? null);
        return true;
      }
      if (name === "toList") return object;
    }

    // Unqualified method call on the current instance.
    if (scope.instance) {
      let current: string | null = scope.instance.className;
      while (current) {
        const parsed = this.getClass(current);
        if (!parsed) break;
        const method = this.findMethodByArity(parsed, name, values.length);
        if (method) return this.evalMethod(scope.instance, method, values, scope);
        current = parsed.superName;
      }
    }
    if (scope.staticClass) {
      const parsed = this.getClass(scope.staticClass);
      const method = this.findMethodByArity(parsed, name, values.length);
      if (method) {
        const instance = this.construct(scope.staticClass, []);
        return this.evalMethod(instance, method, values, scope);
      }
    }

    return null;
  }

  private evalSuperMethod(name: string, args: Value[], scope: Scope): Value {
    if (!scope.instance) return null;
    const parsed = this.getClass(scope.instance.className);
    let current = parsed?.superName ?? null;
    while (current) {
      const parent = this.getClass(current);
      if (!parent) break;
      const method = this.findMethodByArity(parent, name, args.length);
      if (method) return this.evalMethod(scope.instance, method, args, scope);
      current = parent.superName;
    }
    return null;
  }

  private stateMethod(
    state: StateValue,
    name: string,
    args: Parser.SyntaxNode[],
    values: Value[],
    scope: Scope,
  ): Value {
    if (name === "getValue") {
      const property = this.propertyFromArg(args[0], state.schema, scope);
      if (!property) return null;
      this.readStateProperties.add(property.name);
      this.stateReadSink?.add(property.name);
      const value = state.values.get(property.name) ?? state.schema.defaults.get(property.name) ?? "";
      if (property.kind === "boolean") return value === "true";
      if (property.kind === "integer") return Number(value);
      return { kind: "enum", type: property.enumType ?? property.name, value };
    }
    if (name === "getOffset") {
      return { kind: "vec", x: 0, y: 0, z: 0, locational: true } satisfies VecValue;
    }
    if (name === "getShape") {
      const candidate = this.currentCandidate;
      return candidate ? this.shape(candidate, state.schema, { values: state.values }, "getShape") : null;
    }
    if (name === "is") {
      const arg = args[0];
      const object = arg?.childForFieldName("object")?.text;
      const field = arg?.childForFieldName("field")?.text;
      if (object === "Blocks" && field) return this.currentCandidate?.fieldName === field;
      return null;
    }
    if (name === "getBlock") return { kind: "enum", type: "Block", value: "block" };
    if (name === "canBeReplaced") return this.builderReplaceable;
    if (name === "setValue" || name === "getFluidState") return state;
    return null;
  }

  private propertyFromArg(
    node: Parser.SyntaxNode | undefined,
    schema: StateSchema,
    scope: Scope,
  ): StateProperty | null {
    if (!node) return null;
    let value: Value = null;
    try {
      value = this.evalExpression(node, scope);
    } catch {
      value = null;
    }
    if (value && typeof value === "object" && "kind" in value && value.kind === "property") {
      return (value as PropertyRef).property;
    }
    if (node.type === "method_invocation") {
      const name = nodeFieldText(node, "name");
      if (name) {
        let current: string | null = scope.instance?.className ?? null;
        while (current) {
          const parsed = this.getClass(current);
          const method = this.findMethodByArity(parsed, name, getMethodArguments(node).length);
          if (method) {
            const returned = method.body?.descendantsOfType("return_statement")[0]?.namedChildren[0];
            if (returned) return this.propertyFromArg(returned, schema, scope);
            break;
          }
          current = parsed?.superName ?? null;
        }
      }
    }
    if (typeof value === "string") {
      return (
        schema.byField.get(value) ?? schema.properties.find(property => property.name === value.toLowerCase()) ?? null
      );
    }
    const field = fieldName(node);
    return (
      schema.byField.get(field) ?? schema.properties.find(property => property.name === field.toLowerCase()) ?? null
    );
  }

  private enumMethod(value: EnumValue, name: string): Value {
    if (name === "ordinal") {
      const internal = value.type.includes("/") ? value.type : this.sources.internalName(value.type);
      const header = internal ? this.sources.header(internal) : null;
      const constants = enumConstantNames(header);
      return constants.indexOf(value.value);
    }
    if (name === "getSerializedName" || name === "toString") return value.value;
    if (value.type === "Direction" || value.value in DIRECTION_DATA) {
      const data = DIRECTION_DATA[value.value];
      if (data) {
        if (name === "getAxis") return { kind: "enum", type: "Axis", value: data.axis };
        if (name === "isHorizontal") return data.axis !== "y";
        if (name === "getOpposite") return { kind: "enum", type: "Direction", value: data.opposite };
        if (name === "getClockWise") return { kind: "enum", type: "Direction", value: data.clockwise };
        if (name === "getCounterClockWise") return { kind: "enum", type: "Direction", value: data.counterClockwise };
      }
    }
    if (name === "isHorizontal") return value.value !== "y";
    if (name === "isVertical") return value.value === "y";
    return null;
  }

  private applyFunction(fn: FunctionValue, args: Value[]): Value {
    const scope: Scope = {
      vars: new Map(fn.scope.vars),
      instance: fn.scope.instance,
      staticClass: fn.scope.staticClass,
    };
    for (let i = 0; i < fn.params.length; i++) scope.vars.set(fn.params[i]!, args[i] ?? null);
    const result = fn.body.type === "block" ? this.evalReturns(fn.body, scope) : this.evalExpression(fn.body, scope);
    return result === undefined ? null : result;
  }

  private evalObjectCreation(node: Parser.SyntaxNode, scope: Scope): Value {
    const type = nodeField(node, "type");
    const typeName = type ? typeBaseName(type) : "";
    const args = getMethodArguments(node).map(arg => this.evalExpression(arg, scope));
    if (typeName === "Vec3") {
      return { kind: "vec", x: Number(args[0] ?? 0), y: Number(args[1] ?? 0), z: Number(args[2] ?? 0) };
    }
    if (typeName.includes("Map")) {
      const source = args[0];
      return source instanceof Map ? new Map(source) : new Map();
    }
    if (typeName.includes("List") || typeName.includes("Set")) {
      const source = args[0];
      return Array.isArray(source) ? [...source] : [];
    }
    return null;
  }

  private evalSwitch(node: Parser.SyntaxNode, scope: Scope): Value | undefined {
    const parts = switchParts(node);
    if (!parts.switchBlock) return undefined;

    const property = parts.propertyInvocation
      ? this.propertyFromArg(getMethodArguments(parts.propertyInvocation)[0], schemaFromScope(scope), scope)
      : null;

    let caseValue: Value;
    if (parts.synthetic && property) {
      const state = scope.vars.get("state");
      const raw =
        state && typeof state === "object" && "kind" in state && state.kind === "state"
          ? ((state as StateValue).values.get(property.name) ?? "")
          : "";
      const ordinals = property.ordinalValues ?? property.values;
      caseValue = ordinals.indexOf(raw) + 1;
    } else {
      caseValue = parts.condition ? this.evalExpression(parts.condition, scope) : null;
    }

    const labelMatches = (label: Parser.SyntaxNode): boolean =>
      nodeChildren(label).some(child => {
        if (
          child.type === "identifier" &&
          caseValue &&
          typeof caseValue === "object" &&
          "kind" in caseValue &&
          caseValue.kind === "enum"
        ) {
          return nodeText(child).toLowerCase() === caseValue.value;
        }
        const value = this.evalExpression(child, scope);
        return valueKey(value) === valueKey(caseValue);
      });
    const groups = parts.groups;
    const labelsOf = (group: Parser.SyntaxNode) => {
      let labels = parts.labels.get(group);
      if (!labels) {
        labels = nodeChildren(group).filter(child => child.type === "switch_label");
        parts.labels.set(group, labels);
      }
      return labels;
    };
    const hasExplicitMatch = groups.some(group =>
      labelsOf(group).some(label => nodeText(label) !== "default" && labelMatches(label)),
    );
    const matches = (group: Parser.SyntaxNode) =>
      labelsOf(group).some(label => (nodeText(label) === "default" ? !hasExplicitMatch : labelMatches(label)));

    if (groups.some(group => group.type === "switch_rule")) {
      for (const rule of groups) {
        if (rule.type !== "switch_rule" || !matches(rule)) continue;
        const body = nodeChildren(rule).find(child => child.type !== "switch_label");
        if (!body) continue;
        if (body.type === "block") return this.evalReturns(body, scope);
        if (body.type === "expression_statement") {
          const expression = nodeChildren(body)[0];
          return expression ? this.evalExpression(expression, scope) : undefined;
        }
        return this.evalExpression(body, scope);
      }
      return undefined;
    }

    let active = false;
    for (const group of groups) {
      if (group.type !== "switch_block_statement_group") continue;
      if (!active && !matches(group)) continue;
      active = true;
      for (const statement of nodeChildren(group)) {
        if (statement.type === "switch_label") continue;
        if (statement.type === "break_statement") return undefined;
        const result = this.execStatement(statement, scope);
        if (result !== undefined) return result;
      }
    }
    return undefined;
  }

  private defaultStateValue(): StateValue {
    const schema = this.currentSchema ?? dummySchema();
    return { kind: "state", values: defaultState(schema).values, schema };
  }

  private contextMethod(name: string, values: Value[]): Value {
    const scenario = collisionScenario(this.collisionContext);
    if (name === "isPlacement") {
      this.usedCollisionContext = true;
      return scenario.placement;
    }
    if (name === "isDescending") {
      this.usedCollisionContext = true;
      return scenario.descending;
    }
    if (name === "isAbove") {
      this.usedCollisionContext = true;
      if (scenario.isAboveDefault) return values[2] === true;
      const shape = values[0];
      if (!isShape(shape)) return true;
      const maxY = shape.boxes.reduce((max, item) => Math.max(max, item.maxY), 0);
      return scenario.entityBottom > maxY - 1e-5;
    }
    if (name === "alwaysCollideWithFluid") return false;
    if (name === "getEntity") {
      this.usedEntityContext = true;
      return scenario.entity ? { kind: "entity", profile: scenario.entity } : null;
    }
    if (name === "isHoldingItem" || name === "canStandOnFluid" || name === "isHolding") return false;
    return null;
  }

  private placeContextMethod(name: string, _values: Value[]): Value {
    if (name === "getItemInHand") return { kind: "item_stack" } satisfies ItemStackValue;
    if (name === "isSecondaryUseActive" || name === "replacingClickedOnBlock") return false;
    if (name === "getClickedFace") return { kind: "enum", type: "Direction", value: "up" };
    if (name === "getClickLocation") return { kind: "vec", x: 0, y: 0, z: 0 } satisfies VecValue;
    if (name === "getClickedPos") return posValue();
    if (name === "getLevel") return levelValue();
    return null;
  }

  private itemStackMethod(name: string, _values: Value[]): Value {
    if (name === "is") return false;
    if (name === "isEmpty") return false;
    if (name === "getItem") return "other_item";
    if (name === "getCount") return 1;
    return null;
  }

  private entityMethod(entity: EntityValue, name: string, values: Value[]): Value {
    if (name === "is") {
      const target = values[0];
      if (target && typeof target === "object" && "kind" in target && target.kind === "enum") {
        return target.value === "powder_snow_walkable_mobs" && entity.profile.walkableMob;
      }
      return false;
    }
    if (name === "getItemBySlot" || name === "getMainHandItem") {
      return { kind: "item", profile: entity.profile } satisfies ItemValue;
    }
    if (name === "isDescending") return false;
    return null;
  }

  private itemMethod(item: ItemValue, name: string, values: Value[]): Value {
    if (name === "is") {
      const target = values[0];
      if (target && typeof target === "object" && "kind" in target && target.kind === "enum") {
        return target.value === "leather_boots" && item.profile.leatherBoots;
      }
      return false;
    }
    return null;
  }

  private levelMethod(name: string, _values: Value[]): Value {
    if (name === "getBlockEntity" || name === "getBlockState" || name === "getFluidState") return null;
    if (name === "isClientSide") return false;
    return null;
  }

  private posMethod(_pos: PosValue, name: string, _values: Value[]): Value {
    if (name === "getX" || name === "getY" || name === "getZ") return 0;
    if (name === "relative" || name === "above" || name === "below" || name === "offset") return _pos;
    return null;
  }

  private nativeStaticCall(
    objectName: string,
    name: string,
    _argNodes: Parser.SyntaxNode[],
    values: Value[],
    _scope: Scope,
  ): Value | typeof NO_VALUE {
    if (objectName === "Block") {
      switch (name) {
        case "box": {
          const nums = numericArgs(values, 6, "Block.box");
          return box(nums[0]!, nums[1]!, nums[2]!, nums[3]!, nums[4]!, nums[5]!);
        }
        case "column": {
          const count = values.length === 3 ? 3 : 4;
          const nums = numericArgs(values, count, "Block.column");
          return count === 3 ? column(nums[0]!, nums[1]!, nums[2]!) : column(nums[0]!, nums[1]!, nums[2]!, nums[3]!);
        }
        case "cube": {
          const count = values.length === 1 ? 1 : 3;
          const nums = numericArgs(values, count, "Block.cube");
          return count === 1 ? cube(nums[0]!) : cube(nums[0]!, nums[1]!, nums[2]!);
        }
        case "boxZ": {
          const count = values.length === 3 ? 3 : values.length === 4 ? 4 : 5;
          const nums = numericArgs(values, count, "Block.boxZ");
          if (count === 3) return boxZ(nums[0]!, nums[1]!, nums[2]!);
          if (count === 4) return boxZ(nums[0]!, nums[1]!, nums[2]!, nums[3]!);
          return boxZ(nums[0]!, nums[1]!, nums[2]!, nums[3]!, nums[4]!);
        }
        case "boxes": {
          const count = numericArgs(values, 1, "Block.boxes")[0]!;
          const fn = values[1];
          if (!fn || typeof fn !== "object" || !("kind" in fn) || fn.kind !== "function") return [];
          const result: Value[] = [];
          for (let i = 0; i <= count; i++) result.push(this.applyFunction(fn as FunctionValue, [i]));
          return result;
        }
      }
    }

    if (objectName === "Shapes") {
      const first = values[0] as VoxelShape;
      switch (name) {
        case "empty":
          return empty();
        case "block":
          return block();
        case "box":
        case "create": {
          const nums = numericArgs(values, 6, `Shapes.${name}`);
          return box(nums[0]! * 16, nums[1]! * 16, nums[2]! * 16, nums[3]! * 16, nums[4]! * 16, nums[5]! * 16);
        }
        case "or": {
          let result = first;
          if (!isShape(result)) throw new UnsupportedShape("Shapes.or received a non-shape");
          // Decompilers sometimes keep the varargs array literal (`new VoxelShape[]{...}`).
          for (let i = 1; i < values.length; i++) {
            const next = values[i];
            for (const shape of Array.isArray(next) ? next : [next]) {
              if (!isShape(shape)) throw new UnsupportedShape("Shapes.or received a non-shape");
              result = shapeUnion(result, shape);
            }
          }
          return result;
        }
        case "join": {
          const second = values[1];
          if (!isShape(first) || !isShape(second)) throw new UnsupportedShape("Shapes.join received a non-shape");
          const op = (values[2] as BooleanOp | undefined) ?? "OR";
          if (op === "FALSE" || op === "TRUE") {
            throw new UnsupportedShape(`Shapes.join BooleanOp.${op} is not supported`);
          }
          return shapeJoin(first, second, op);
        }
        case "rotate":
          return applyMatrix(first, rotationMatrix(values[1] ?? null));
        case "rotateHorizontal": {
          const initial = values[1] ? rotationMatrix(values[1] ?? null) : identityMatrix();
          return rotateHorizontalWithInitial(first, initial);
        }
        case "rotateAll": {
          const center = values[1];
          if (center && typeof center === "object" && "kind" in center && center.kind === "vec") {
            const vec = center as VecValue;
            return rotateAllWithInitial(first, identityMatrix(), vec.x * 16, vec.y * 16, vec.z * 16);
          }
          return rotateAllWithInitial(first, identityMatrix());
        }
        case "rotateHorizontalAxis":
          return rotateHorizontalAxis(first);
        case "rotateAllAxis":
          return rotateAllAxis(first);
        case "rotateAttachFace":
          return rotateAttachFace(first);
      }
    }

    if (objectName === "Util" && name === "make") {
      const initial = values[0];
      const fn = values.length > 1 ? values[1] : initial;
      if (fn && typeof fn === "object" && "kind" in fn && fn.kind === "function") {
        return this.applyFunction(fn, values.length > 1 ? [initial ?? null] : []);
      }
      return initial ?? null;
    }
    if (objectName === "Util" && name === "mapValues") {
      const map = values[0];
      const fn = values[1];
      if (!(map instanceof Map) || !fn || typeof fn !== "object" || !("kind" in fn) || fn.kind !== "function") {
        return new Map();
      }
      const result = new Map<string, Value>();
      for (const [key, value] of map) result.set(key, this.applyFunction(fn as FunctionValue, [value]));
      return result;
    }
    if (objectName === "Maps" && name === "newEnumMap") return values[0] instanceof Map ? values[0] : new Map();
    // Identity maps are keyed by Block/BlockState instances; their ids are unique, so a plain map is equivalent.
    if (
      objectName === "Maps" &&
      (name === "newHashMap" || name === "newLinkedHashMap" || name === "newIdentityHashMap")
    ) {
      return values[0] instanceof Map ? new Map(values[0]) : new Map();
    }
    if (objectName === "Map" && name === "entry") {
      return { kind: "entry", key: valueKey(values[0] ?? null), value: values[1] ?? null } satisfies EntryValue;
    }
    if (objectName === "Map" && name === "of") {
      const map = new Map<string, Value>();
      for (let i = 0; i + 1 < values.length; i += 2) map.set(valueKey(values[i]!), values[i + 1]!);
      return map;
    }
    if (objectName === "Map" && name === "ofEntries") {
      const map = new Map<string, Value>();
      for (const value of values) {
        if (value && typeof value === "object" && "kind" in value && value.kind === "entry") {
          map.set(value.key, value.value);
        }
      }
      return map;
    }
    if (objectName === "IntStream" && name === "rangeClosed") {
      const start = Number(values[0]);
      const end = Number(values[1]);
      const valuesOut: number[] = [];
      for (let i = start; i <= end; i++) valuesOut.push(i);
      return { kind: "intstream", values: valuesOut };
    }
    if (objectName === "List" && name === "of") return values;
    if (objectName === "List" && name === "copyOf") return Array.isArray(values[0]) ? [...values[0]] : [];
    if (objectName === "Set" && name === "of") return values;
    if (objectName === "Set" && name === "copyOf") return Array.isArray(values[0]) ? [...values[0]] : [];
    if (objectName === "Arrays" && name === "asList") {
      return values.length === 1 && Array.isArray(values[0]) ? [...values[0]] : values;
    }
    if (objectName === "Collections") {
      if (name === "emptyList" || name === "emptySet") return [];
      if (name === "singletonList") return [values[0] ?? null];
      if (name === "unmodifiableList" || name === "unmodifiableSet") {
        return Array.isArray(values[0]) ? [...values[0]] : [];
      }
    }
    if (objectName === "Optional") {
      if (name === "empty") return { kind: "optional", value: null } satisfies OptionalValue;
      if (name === "of" || name === "ofNullable") {
        return { kind: "optional", value: values[0] ?? null } satisfies OptionalValue;
      }
    }
    if (objectName === "Math") {
      const nums = values.map(v => Number(v));
      if (name === "min") return Math.min(...nums);
      if (name === "max") return Math.max(...nums);
      if (name === "clamp") return Math.min(Math.max(nums[0]!, nums[1]!), nums[2]!);
      if (name === "abs") return Math.abs(nums[0]!);
      if (name === "floor") return Math.floor(nums[0]!);
      if (name === "ceil") return Math.ceil(nums[0]!);
      if (name === "round") return Math.round(nums[0]!);
      if (name === "sqrt") return Math.sqrt(nums[0]!);
      if (name === "pow") return Math.pow(nums[0]!, nums[1]!);
      if (name === "signum") return Math.sign(nums[0]!);
    }
    if (objectName === "RotationSegment" && name === "convertToSegment") {
      return rotationSegment(values[0] ?? null);
    }
    if (NATIVE_NAMESPACES.has(objectName)) {
      this.warnOnce(`native:${objectName}.${name}`, `shape evaluator: unsupported ${objectName}.${name}()`);
    }
    return NO_VALUE;
  }

  private nativeValueCall(
    object: Value,
    name: string,
    _argNodes: Parser.SyntaxNode[],
    values: Value[],
    _scope: Scope,
  ): Value | typeof NO_VALUE {
    if (isShape(object)) {
      switch (name) {
        case "move": {
          const vec = values[0];
          if (vec && typeof vec === "object" && "kind" in vec && vec.kind === "vec") {
            const moved = moveShape(object, vec.x * 16, vec.y * 16, vec.z * 16);
            if (vec.locational) moved.locational = true;
            return moved;
          }
          return moveShape(
            object,
            Number(values[0] ?? 0) * 16,
            Number(values[1] ?? 0) * 16,
            Number(values[2] ?? 0) * 16,
          );
        }
        case "optimize":
          return object;
        case "max":
          return shapeMax(object, enumAxis(values[0] ?? null));
        case "min":
          return shapeMin(object, enumAxis(values[0] ?? null));
        case "isEmpty":
          return object.boxes.length === 0;
        case "bounds":
          return object;
      }
    }
    if (object && typeof object === "object" && "kind" in object && object.kind === "vec") {
      if (name === "scale") {
        const factor = Number(values[0] ?? 1);
        return { kind: "vec", x: object.x * factor, y: object.y * factor, z: object.z * factor } satisfies VecValue;
      }
    }
    return NO_VALUE;
  }
}

const NO_VALUE = Symbol("no-value");
const UNENCODABLE = Symbol("unencodable");
const objectKeys = new WeakMap<object, number>();
let nextObjectKey = 1;

function numericArgs(values: Value[], count: number, call: string): number[] {
  if (values.length < count) {
    throw new UnsupportedShape(`${call} expected ${count} numbers`);
  }
  const numbers: number[] = [];
  for (let index = 0; index < count; index++) {
    const value = values[index];
    if (typeof value !== "number" || !Number.isFinite(value)) {
      throw new UnsupportedShape(`${call} expected finite numbers`);
    }
    numbers.push(value);
  }
  return numbers;
}

function isShape(value: Value | undefined): value is VoxelShape {
  return Boolean(value && typeof value === "object" && "boxes" in value);
}

function computeFingerprint(instance: Instance, fields: Set<string>): string | null {
  if (fields.size === 0) return "";
  const parts: unknown[] = [];
  for (const name of [...fields].toSorted()) {
    const encoded = encodeValue(instance.fields.get(name), new Set(), 0);
    if (encoded === UNENCODABLE) return null;
    parts.push([name, encoded]);
  }
  return JSON.stringify(parts);
}

/**
 * Encodes a value so that equal encodings imply equal evaluation inputs.
 * Anything outside the known shapes returns UNENCODABLE, which disables caching for that class.
 */
function encodeValue(value: Value | undefined, seen: Set<object>, depth: number): unknown {
  if (value === null || value === undefined) return null;
  if (typeof value === "number" || typeof value === "boolean" || typeof value === "string") return value;
  if (typeof value !== "object") return UNENCODABLE;
  if (depth > MAX_FINGERPRINT_DEPTH || seen.has(value)) return UNENCODABLE;

  if (isShape(value)) {
    return ["shape", Boolean(value.locational), value.boxes.map(b => [b.minX, b.minY, b.minZ, b.maxX, b.maxY, b.maxZ])];
  }

  seen.add(value);
  try {
    if (Array.isArray(value)) return ["list", value.map(item => encodeValue(item, seen, depth + 1))];
    if (value instanceof Map) {
      const entries: unknown[] = [];
      for (const key of [...value.keys()].toSorted()) {
        entries.push([key, encodeValue(value.get(key), seen, depth + 1)]);
      }
      return ["map", entries];
    }
    switch ((value as { kind?: string }).kind) {
      case "enum": {
        const enumValue = value as EnumValue;
        return ["enum", enumValue.type, enumValue.value];
      }
      case "rotation":
        return ["rotation", ...(value as RotationValue).matrix];
      case "vec": {
        const vec = value as VecValue;
        return ["vec", vec.x, vec.y, vec.z, Boolean(vec.locational)];
      }
      case "intstream":
        return ["intstream", (value as IntStreamValue).values];
      case "pos": {
        const pos = value as PosValue;
        return ["pos", pos.x, pos.y, pos.z];
      }
      case "property":
        return ["property", (value as PropertyRef).property.name];
      case "entry": {
        const entry = value as EntryValue;
        return ["entry", entry.key, encodeValue(entry.value, seen, depth + 1)];
      }
      case "optional":
        return ["optional", encodeValue((value as OptionalValue).value ?? null, seen, depth + 1)];
      case "context":
        return ["context"];
      case "level":
        return ["level"];
      case "state": {
        const state = value as StateValue;
        return [
          "state",
          [...state.values.entries()].toSorted((a, b) => a[0].localeCompare(b[0])),
          state.schema.properties.map(property => [property.name, property.values]),
        ];
      }
      case "function": {
        const fn = value as FunctionValue;
        return ["function", fn.params, nodeText(fn.body), encodeScope(fn.scope, seen, depth + 1)];
      }
      default:
        // Includes nested instances and anything the evaluator may add later.
        return UNENCODABLE;
    }
  } finally {
    seen.delete(value);
  }
}

/** `scope.instance` is skipped on purpose: reads through it are recorded as field reads. */
function encodeScope(scope: Scope, seen: Set<object>, depth: number): unknown {
  const vars: unknown[] = [];
  for (const key of [...scope.vars.keys()].toSorted()) {
    vars.push([key, encodeValue(scope.vars.get(key), seen, depth)]);
  }
  return vars;
}

const evaluators = new WeakMap<ModuleContext, ShapeEvaluator>();

/** One evaluator per extraction, so modules share instances and evaluated shapes. */
export function getShapeEvaluator(ctx: ModuleContext): ShapeEvaluator {
  let evaluator = evaluators.get(ctx);
  if (!evaluator) {
    evaluator = new ShapeEvaluator(ctx, createSources(ctx));
    evaluators.set(ctx, evaluator);
  }
  return evaluator;
}

function bindParams(params: string[], args: Value[]): Map<string, Value> {
  const map = new Map<string, Value>();
  for (let i = 0; i < params.length; i++) map.set(params[i]!, args[i] ?? null);
  return map;
}

function findSuperCall(body: Parser.SyntaxNode): Parser.SyntaxNode | null {
  return nodeChildren(body).find(c => c.type === "explicit_constructor_invocation") ?? null;
}

function valueKey(value: Value): string {
  if (value === null) return "null";
  if (typeof value === "boolean" || typeof value === "number" || typeof value === "string") return String(value);
  if (typeof value === "object" && "kind" in value) {
    if (value.kind === "enum") return value.value;
    if (value.kind === "property") return value.property.name;
    if (value.kind === "entry") return (value as unknown as { key: string }).key;
  }
  if (typeof value === "object" && value !== null) {
    let id = objectKeys.get(value);
    if (id === undefined) {
      id = nextObjectKey++;
      objectKeys.set(value, id);
    }
    return `object:${id}`;
  }
  return "";
}

function normalizeBooleanOp(name: string): BooleanOp {
  const map: Record<string, BooleanOp> = {
    OR: "OR",
    AND: "AND",
    ONLY_FIRST: "ONLY_FIRST",
    ONLY_SECOND: "ONLY_SECOND",
    NOT_SAME: "NOT_SAME",
    FALSE: "FALSE",
    TRUE: "TRUE",
  };
  return map[name] ?? "OR";
}

function enumAxis(value: Value): "x" | "y" | "z" {
  if (value && typeof value === "object" && "kind" in value && value.kind === "enum") {
    const axis = value.value;
    if (axis === "x" || axis === "y" || axis === "z") return axis;
  }
  return "y";
}

function identityMatrix(): Matrix {
  return [1, 0, 0, 0, 1, 0, 0, 0, 1];
}

function rotationMatrix(value: Value): Matrix {
  if (value && typeof value === "object" && "kind" in value && value.kind === "rotation") return value.matrix;
  if (typeof value === "string") return matrixForGroup(value);
  return identityMatrix();
}

function composeMatrix(first: Matrix, second: Matrix): Matrix {
  const result: number[] = [];
  for (let row = 0; row < 3; row++) {
    for (let col = 0; col < 3; col++) {
      result.push(
        first[row * 3]! * second[col]! +
          first[row * 3 + 1]! * second[3 + col]! +
          first[row * 3 + 2]! * second[6 + col]!,
      );
    }
  }
  return result as unknown as Matrix;
}

function rotateHorizontalWithInitial(
  shape: VoxelShape,
  initial: Matrix,
  centerX = 8,
  centerY = 8,
  centerZ = 8,
): Map<string, VoxelShape> {
  return new Map([
    ["north", applyMatrix(shape, initial, centerX, centerY, centerZ)],
    ["east", applyMatrix(shape, composeMatrix([0, 0, 1, 0, 1, 0, -1, 0, 0], initial), centerX, centerY, centerZ)],
    ["south", applyMatrix(shape, composeMatrix([-1, 0, 0, 0, 1, 0, 0, 0, -1], initial), centerX, centerY, centerZ)],
    ["west", applyMatrix(shape, composeMatrix([0, 0, -1, 0, 1, 0, 1, 0, 0], initial), centerX, centerY, centerZ)],
  ]);
}

function rotateAllWithInitial(
  shape: VoxelShape,
  initial: Matrix,
  centerX = 8,
  centerY = 8,
  centerZ = 8,
): Map<string, VoxelShape> {
  const result = rotateHorizontalWithInitial(shape, initial, centerX, centerY, centerZ);
  result.set("up", applyMatrix(shape, composeMatrix([1, 0, 0, 0, 0, -1, 0, 1, 0], initial), centerX, centerY, centerZ));
  result.set(
    "down",
    applyMatrix(shape, composeMatrix([1, 0, 0, 0, 0, 1, 0, -1, 0], initial), centerX, centerY, centerZ),
  );
  return result;
}

function contextValue(): ContextValue {
  return { kind: "context" };
}

function levelValue(): LevelValue {
  return { kind: "level" };
}

function posValue(): PosValue {
  return { kind: "pos", x: 0, y: 0, z: 0 };
}

function dummySchema(): StateSchema {
  return { properties: [], byField: new Map(), defaults: new Map(), ignored: new Set() };
}

function schemaFromScope(scope: Scope): StateSchema {
  const state = scope.vars.get("state");
  if (state && typeof state === "object" && "kind" in state && state.kind === "state") return state.schema;
  return dummySchema();
}

const DIRECTION_DATA: Record<string, { axis: string; opposite: string; clockwise: string; counterClockwise: string }> =
  {
    north: { axis: "z", opposite: "south", clockwise: "east", counterClockwise: "west" },
    east: { axis: "x", opposite: "west", clockwise: "south", counterClockwise: "north" },
    south: { axis: "z", opposite: "north", clockwise: "west", counterClockwise: "east" },
    west: { axis: "x", opposite: "east", clockwise: "north", counterClockwise: "south" },
    up: { axis: "y", opposite: "down", clockwise: "north", counterClockwise: "south" },
    down: { axis: "y", opposite: "up", clockwise: "south", counterClockwise: "north" },
  };

/** RotationSegment.convertToSegment(Direction): Direction.get2DDataValue() << 2; vertical directions map to 0. */
const DIRECTION_SEGMENTS: Record<string, number> = { south: 0, west: 4, north: 8, east: 12 };

function rotationSegment(value: Value): number {
  const direction =
    typeof value === "string"
      ? value
      : value && typeof value === "object" && "kind" in value && value.kind === "enum"
        ? value.value
        : "";
  return DIRECTION_SEGMENTS[direction] ?? 0;
}

import { getClassHierarchy, type ClassHierarchy } from "#core/classfile";
import { printWarning } from "#core/log";
import type { ClassRef, FeatureModule } from "#core/pipeline/module";
import type { Jar } from "#core/zip";
import {
  parseDamageCall,
  parseDamageCalls,
  parseDamageCondition,
  parseDamageMethodReference,
  resolveFieldAmount,
  type DamageCall,
} from "#features/blocks/parsers/contact-damage";
import { parseLiquidFluids } from "#features/blocks/parsers/liquid";
import type { StateCondition } from "#features/blocks/parsers/state-conditions";
import { buildConditionalMap, collapseEquivalentValues } from "#features/blocks/shapes/conditions";
import { canonicalStateValue } from "#features/blocks/shapes/directions";
import { createSources } from "#features/blocks/shapes/sources";
import {
  EMPTY_SCHEMA,
  enumerateStatesFor,
  getCachedSchema,
  type ClassSources,
  type StateSchema,
} from "#features/blocks/shapes/state";
import type { BlockModuleImpl } from "#features/blocks/types";
import type { BlockData } from "#types/block";

const BLOCK_PREFIX = "net/minecraft/world/level/block/";
const BLOCK = `${BLOCK_PREFIX}Block`;
const BASE_BEHAVIOUR = `${BLOCK_PREFIX}state/BlockBehaviour`;
const LIQUID_BLOCK = `${BLOCK_PREFIX}LiquidBlock`;
const LAVA_CAULDRON = `${BLOCK_PREFIX}LavaCauldronBlock`;
const ENTITY = "net/minecraft/world/entity/Entity";

interface DamageRule {
  type: string;
  amount?: number;
  amountField?: string;
  stateCondition?: StateCondition;
}

export const damageModule: FeatureModule<BlockData> = {
  id: "block.damage",
  group: "block",
  properties: ["contactDamage", "contactDamageType"],
  requires: ["block.registry", "shared.collision-shapes"],
  classes: ({ zip }) => damageClassRefs(zip),
  create(moduleCtx) {
    const blocksSource = moduleCtx.source("blocks");
    const entitySource = moduleCtx.source(ENTITY);
    const entityCalls = entitySource ? parseDamageCalls(entitySource) : new Map<string, DamageCall>();
    const sources = createSources(moduleCtx);
    const schemaCache = new Map<string, StateSchema>();
    const rules = new Map<string, DamageRule>();

    for (const [internal] of moduleCtx.classHierarchy.entries()) {
      const source = moduleCtx.source(internal);
      if (!source) continue;
      const className = internal.split("/").pop()!;
      const call = parseDamageCall(source);
      if (call) {
        const schema = getCachedSchema(schemaCache, sources, internal);
        rules.set(className, {
          type: call.type,
          amount: call.amount ?? undefined,
          amountField: call.amountField ?? undefined,
          stateCondition: parseDamageCondition(call.node, schema) ?? undefined,
        });
        continue;
      }
      const reference = parseDamageMethodReference(source);
      if (reference?.className === "Entity") {
        const entityCall = entityCalls.get(reference.methodName);
        if (entityCall) {
          rules.set(className, {
            type: entityCall.type,
            amount: entityCall.amount ?? undefined,
            amountField: entityCall.amountField ?? undefined,
          });
        }
      }
    }

    const liquidFluids = parseLiquidFluids(blocksSource);
    const liquidRules = new Map<string, DamageRule>();
    for (const fluid of liquidFluids.values()) {
      const call = [...entityCalls.values()].find(candidate => candidate.type === fluid);
      if (call) {
        liquidRules.set(fluid, {
          type: call.type,
          amount: call.amount ?? undefined,
          amountField: call.amountField ?? undefined,
        });
      }
    }
    const warned = new Set<string>();

    const impl: BlockModuleImpl = {
      apply(row, ctx, { candidate }) {
        const className = candidate.className ?? "";
        const internal = className ? sources.internalName(className) : undefined;
        const rule =
          findRule(rules, internal, ctx.classHierarchy) ??
          (internal !== undefined && ctx.classHierarchy.extendsClass(internal, LIQUID_BLOCK)
            ? liquidRules.get(liquidFluids.get(candidate.fieldName) ?? "")
            : undefined);
        if (!rule) {
          row.contactDamage = 0;
          row.contactDamageType = null;
          return;
        }
        const amount =
          rule.amount ??
          (rule.amountField
            ? resolveFieldAmount(className, rule.amountField, candidate.fieldName, blocksSource, sources)
            : null);
        if (amount === null) {
          const key = `${className}:${rule.amountField}`;
          if (!warned.has(key)) {
            warned.add(key);
            printWarning(`could not resolve ${key} for ${candidate.blockId}`);
          }
          row.contactDamage = 0;
          row.contactDamageType = null;
          return;
        }
        writeDamage(row, rule, amount, internal, sources, schemaCache);
      },
    };
    return impl;
  },
};

function writeDamage(
  row: BlockData,
  rule: DamageRule,
  amount: number,
  internal: string | undefined,
  sources: ClassSources,
  schemaCache: Map<string, StateSchema>,
): void {
  const schema = internal ? getCachedSchema(schemaCache, sources, internal) : EMPTY_SCHEMA;
  const property = rule.stateCondition ? stateProperty(rule.stateCondition, schema) : null;
  if (!rule.stateCondition || !property) {
    row.contactDamage = amount;
    row.contactDamageType = rule.type;
    return;
  }
  const states = enumerateStatesFor(schema, [property]);
  const order = new Map(schema.properties.map((entry, index) => [entry.name, index]));
  const options = { order: (name: string) => order.get(name) ?? 1000 };
  const active = (value: string) => rule.stateCondition!.trueKeys.includes(`${property}=${value}`);
  row.contactDamage = collapseEquivalentValues(
    buildConditionalMap(
      states.map(state => ({
        values: state.values,
        value: active(state.values.get(property) ?? "") ? amount : 0,
      })),
      options,
    ),
    canonicalStateValue,
  );
  row.contactDamageType = collapseEquivalentValues(
    buildConditionalMap<string | null>(
      states.map(state => ({
        values: state.values,
        value: active(state.values.get(property) ?? "") ? rule.type : null,
      })),
      options,
    ),
    canonicalStateValue,
  );
}

function stateProperty(condition: StateCondition, schema: StateSchema): string | null {
  const names = [...new Set([...condition.trueKeys, ...condition.falseKeys].map(key => key.split("=")[0]))].filter(
    (name): name is string => Boolean(name),
  );
  return names.length === 1 && schema.properties.some(property => property.name === names[0]) ? names[0]! : null;
}

function findRule(
  rules: Map<string, DamageRule>,
  internal: string | undefined,
  hierarchy: ClassHierarchy,
): DamageRule | undefined {
  let current: string | null = internal ?? null;
  while (current) {
    const rule = rules.get(current.split("/").pop()!);
    if (rule) return rule;
    current = hierarchy.superClass(current);
  }
  return undefined;
}

/** Classes whose entityInside/stepOn mentions damageSources, plus their subclasses. */
function damageClassRefs(zip: Jar): ClassRef[] {
  const hierarchy = getClassHierarchy(zip, BLOCK_PREFIX);
  const roots = new Set<string>();
  for (const [name, info] of hierarchy.entries()) {
    if (name === BLOCK || name === BASE_BEHAVIOUR || name.includes("$")) continue;
    if (!info.strings?.has("damageSources") || (!info.strings.has("hurt") && !info.strings.has("hurtServer"))) {
      continue;
    }
    let current: string | null = name;
    while (current && current !== BLOCK && current !== BASE_BEHAVIOUR) {
      const methods = hierarchy.methodNames(current);
      if (methods && (methods.has("entityInside") || methods.has("stepOn"))) {
        roots.add(name);
        break;
      }
      current = hierarchy.superClass(current);
    }
  }

  const refs = new Map<string, ClassRef>();
  for (const [name] of hierarchy.entries()) {
    if (name === BLOCK || name === BASE_BEHAVIOUR || name.includes("$")) continue;
    let current: string | null = name;
    while (current) {
      if (roots.has(current)) {
        refs.set(name, { key: name, names: [name] });
        break;
      }
      current = hierarchy.superClass(current);
    }
  }
  // LavaCauldronBlock's entityInside only references Entity::lavaHurt, not damageSources.
  refs.set(LAVA_CAULDRON, { key: LAVA_CAULDRON, names: [LAVA_CAULDRON] });
  refs.set(ENTITY, { key: ENTITY, names: [ENTITY] });
  return [...refs.values()];
}

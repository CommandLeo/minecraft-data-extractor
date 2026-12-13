import { describe, expect, test } from "bun:test";

import type Parser from "tree-sitter";

import { getJavaParser, getMethodArguments } from "#core/java";
import { resolveRepairable } from "#features/items/parsers/common";
import {
  entityTypeIdsFromArgs,
  isExplosionDamageResistant,
  isWaypointHideComponent,
  parseSulfurCubeArchetypeMappings,
  pickSulfurCubeArchetype,
} from "#features/items/parsers/special";

const ITEM_TAGS = `
class ItemTags {
  public static final TagKey<Item> SULFUR_CUBE_ARCHETYPE_REGULAR = bind("sulfur_cube_archetype/regular");
  public static final TagKey<Item> SULFUR_CUBE_ARCHETYPE_BOUNCY = bind("sulfur_cube_archetype/bouncy");
}`;

const ARCHETYPES = `
class SulfurCubeArchetypes {
  public static final ResourceKey<SulfurCubeArchetype> REGULAR = createKey(Identifier.withDefaultNamespace("regular"));
  public static final ResourceKey<SulfurCubeArchetype> BOUNCY = createKey(Identifier.withDefaultNamespace("bouncy"));

  public static void bootstrap(final BootstrapContext<SulfurCubeArchetype> context) {
    register(context, REGULAR, ItemTags.SULFUR_CUBE_ARCHETYPE_REGULAR, archetype(1.0F), true);
    register(context, BOUNCY, ItemTags.SULFUR_CUBE_ARCHETYPE_BOUNCY, archetype(2.0F), true);
  }
}`;

function invocation(source: string): Parser.SyntaxNode {
  const tree = getJavaParser().parse(source);
  return tree.rootNode.descendantsOfType("method_invocation")[0]!;
}

describe("item tag derived properties", () => {
  test("maps archetype tags to code ids", () => {
    const mappings = parseSulfurCubeArchetypeMappings(ITEM_TAGS, ARCHETYPES);
    expect(mappings).toEqual([
      { tagId: "minecraft:sulfur_cube_archetype/regular", archetypeId: "minecraft:regular" },
      { tagId: "minecraft:sulfur_cube_archetype/bouncy", archetypeId: "minecraft:bouncy" },
    ]);
  });

  test("picks the first matching archetype", () => {
    const mappings = parseSulfurCubeArchetypeMappings(ITEM_TAGS, ARCHETYPES);
    expect(pickSulfurCubeArchetype(["minecraft:logs", "minecraft:sulfur_cube_archetype/bouncy"], mappings)).toBe(
      "minecraft:bouncy",
    );
    expect(pickSulfurCubeArchetype(["minecraft:stone"], mappings)).toBeNull();
  });

  test("extracts namespaced entity ids", () => {
    const call = invocation(
      "class A { void f() { loweredMobVisibility(EntityTypeIds.PIGLIN, EntityTypeIds.PIGLIN_BRUTE); } }",
    );
    expect(
      entityTypeIdsFromArgs(
        getMethodArguments(call),
        new Map([
          ["PIGLIN", "piglin"],
          ["PIGLIN_BRUTE", "piglin_brute"],
        ]),
      ),
    ).toEqual(["minecraft:piglin", "minecraft:piglin_brute"]);
  });

  test("detects explosion damage resistance", () => {
    const explosion = invocation(
      "class A { void f() { delayedComponent(DataComponents.DAMAGE_RESISTANT, context -> new DamageResistant(context.getOrThrow(DamageTypeTags.IS_EXPLOSION))); } }",
    );
    expect(isExplosionDamageResistant(getMethodArguments(explosion))).toBe(true);

    const fire = invocation(
      "class A { void f() { delayedComponent(DataComponents.DAMAGE_RESISTANT, context -> new DamageResistant(context.getOrThrow(DamageTypeTags.IS_FIRE))); } }",
    );
    expect(isExplosionDamageResistant(getMethodArguments(fire))).toBe(false);
  });

  test("detects the waypoint hide attribute component", () => {
    const call = invocation(
      "class A { void f() { component(DataComponents.ATTRIBUTE_MODIFIERS, ItemAttributeModifiers.builder().add(Attributes.WAYPOINT_TRANSMIT_RANGE, WAYPOINT_TRANSMIT_RANGE_HIDE_MODIFIER, EquipmentSlotGroup.HEAD, Display.hidden()).build()); } }",
    );
    expect(isWaypointHideComponent(getMethodArguments(call))).toBe(true);
  });

  test("expands repairable tags and wraps plain item ids", () => {
    const rawTags = new Map([
      ["minecraft:wooden_tool_materials", ["#minecraft:planks", "minecraft:stick"]],
      ["minecraft:planks", ["minecraft:oak_planks", "minecraft:birch_planks"]],
    ]);
    expect(resolveRepairable("#minecraft:wooden_tool_materials", rawTags)).toEqual([
      "minecraft:birch_planks",
      "minecraft:oak_planks",
      "minecraft:stick",
    ]);
    expect(resolveRepairable("minecraft:iron_ingot", rawTags)).toEqual(["minecraft:iron_ingot"]);
  });
});

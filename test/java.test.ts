import { describe, expect, test } from "bun:test";

import {
  evaluateIntExpression,
  evaluateNumberExpression,
  getFieldAccess,
  getJavaParser,
  getMethodArguments,
  getNumberLiteral,
  typeArguments,
  typeBaseName,
} from "#core/java";

function firstValue(source: string): import("tree-sitter").SyntaxNode | null {
  const tree = getJavaParser().parse(source);
  return (
    tree.rootNode
      .descendantsOfType("field_declaration")[0]
      ?.namedChildren.find(c => c.type === "variable_declarator")
      ?.childForFieldName("value") ?? null
  );
}

function fieldTypes(source: string): import("tree-sitter").SyntaxNode[] {
  return getJavaParser()
    .parse(source)
    .rootNode.descendantsOfType("field_declaration")
    .map(field => field.childForFieldName("type"))
    .filter((type): type is import("tree-sitter").SyntaxNode => type !== null);
}

describe("java AST helpers", () => {
  test("parses decimal, hex and negative numbers", () => {
    expect(getNumberLiteral(firstValue("class A { int x = 42; }"))).toBe(42);
    expect(getNumberLiteral(firstValue("class A { int x = 0x10; }"))).toBe(16);
    expect(getNumberLiteral(firstValue("class A { float x = -0.5F; }"))).toBe(-0.5);
  });

  test("handles Java literal bases, suffixes and separators", () => {
    expect(getNumberLiteral(firstValue("class A { int x = 0xDEAD_BEEF; }"))).toBe(0xdeadbeef);
    expect(getNumberLiteral(firstValue("class A { int x = 0b1010; }"))).toBe(10);
    expect(getNumberLiteral(firstValue("class A { int x = 0777; }"))).toBe(511);
    expect(getNumberLiteral(firstValue("class A { long x = 1_000L; }"))).toBe(1000);
  });

  test("evaluates integer expressions and casts", () => {
    const variables = new Map([["baseUnit", 200]]);
    expect(evaluateIntExpression(firstValue("class A { int x = baseUnit * 3 / 2; }"), variables)).toBe(300);
    expect(evaluateIntExpression(firstValue("class A { int x = 1 + baseUnit / 3; }"), variables)).toBe(67);
    expect(evaluateIntExpression(firstValue("class A { int x = (int)(baseUnit * 2); }"), variables)).toBe(400);
  });

  test("evaluates float expressions and resolved calls", () => {
    const value = evaluateNumberExpression(firstValue("class A { float x = 1.5F / 2 + getWidth(); }"), {
      resolveCall: call => (call.childForFieldName("name")?.text === "getWidth" ? 0.5 : null),
    });
    expect(value).toBe(1.25);
  });

  test("reads method arguments", () => {
    const tree = getJavaParser().parse("class A { void f() { g(1, 2); } }");
    const invocation = tree.rootNode.descendantsOfType("method_invocation")[0]!;
    expect(getMethodArguments(invocation).map(arg => arg.text)).toEqual(["1", "2"]);
  });

  test("reads field access", () => {
    const tree = getJavaParser().parse("class A { void f() { MapColor.STONE.toString(); } }");
    const access = tree.rootNode.descendantsOfType("field_access")[0]!;
    expect(getFieldAccess(access)).toEqual({ object: "MapColor", field: "STONE" });
  });

  test("reduces type names to their simple outer name", () => {
    const types = fieldTypes(`
      class A {
        Block a;
        BlockBehaviour.Properties b;
        net.minecraft.world.level.block.Block c;
        ColorCollection<net.minecraft.world.level.block.Block> d;
        WeatheringCopperCollection.ByState<String> e;
        Block[][] f;
      }
    `);

    expect(types.map(typeBaseName)).toEqual(["Block", "Properties", "Block", "ColorCollection", "ByState", "Block"]);
  });

  test("reads generic type arguments", () => {
    const types = fieldTypes(`
      class A {
        EntityType<Cow> a;
        EntityType<net.minecraft.world.entity.animal.Cow> b;
        ResourceKey<BlockSoundSet> c;
      }
    `);

    expect(types.map(type => typeArguments(type).map(typeBaseName))).toEqual([["Cow"], ["Cow"], ["BlockSoundSet"]]);
  });
});

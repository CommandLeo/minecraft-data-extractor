import { describe, expect, test } from "bun:test";

import { parseJavaSource } from "#core/java";
import { evaluateStatePredicate } from "#features/blocks/parsers/predicates";

const BLOCKS = `
class Blocks {
  static final StatePredicate NOT_EXTENDED_PISTON = (state, level, pos) -> !(Boolean)state.getValue(PistonBaseBlock.EXTENDED);
  static final StatePredicate NOT_CLOSED_SHULKER =
    (state, level, pos) -> level.getBlockEntity(pos) instanceof ShulkerBoxBlockEntity shulker && !shulker.isClosed();
  static final StatePredicate EITHER = (state, level, pos) -> (Boolean)state.getValue(FIRST) || (Boolean)state.getValue(SECOND);

  private static boolean never(final BlockState state, final BlockGetter level, final BlockPos pos) {
    return false;
  }

  private static boolean always(final BlockState state, final BlockGetter level, final BlockPos pos) {
    return true;
  }
}
`;

const USAGE = `
class Usage {
  static final Object A = Blocks::never;
  static final Object B = Blocks::always;
  static final Object C = NOT_EXTENDED_PISTON;
  static final Object D = NOT_CLOSED_SHULKER;
  static final Object E = EITHER;
}
`;

describe("state predicates", () => {
  const blocksTree = parseJavaSource(BLOCKS);
  const usage = parseJavaSource(USAGE).rootNode.descendantsOfType("field_declaration");
  const value = (name: string) =>
    usage
      .find(field => field.text.includes(` ${name} =`))
      ?.namedChildren.find(child => child.type === "variable_declarator")
      ?.childForFieldName("value");

  test("resolves constant and state-only predicates", () => {
    expect(evaluateStatePredicate(value("A"), blocksTree)).toBe(false);
    expect(evaluateStatePredicate(value("B"), blocksTree)).toBe(true);
    expect(evaluateStatePredicate(value("C"), blocksTree)).toEqual({
      "extended=false": true,
      "extended=true": false,
    });
  });

  test("leaves block-entity predicates unresolved", () => {
    expect(evaluateStatePredicate(value("D"), blocksTree)).toBeUndefined();
  });

  test("nests predicates that read several state properties", () => {
    expect(evaluateStatePredicate(value("E"), blocksTree)).toEqual({
      "first=false": { "second=false": false, "second=true": true },
      "first=true": true,
    });
  });
});

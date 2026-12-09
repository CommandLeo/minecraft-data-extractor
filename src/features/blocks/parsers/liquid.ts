import { getFieldAccess, getMethodArguments, getVariableDeclarator, parseJavaSource, typeBaseName } from "#core/java";

/** Maps Blocks.java fields that create a LiquidBlock to their fluid name. */
export function parseLiquidFluids(source: string | undefined): Map<string, string> {
  const fluids = new Map<string, string>();
  if (!source) return fluids;
  const tree = parseJavaSource(source);
  for (const field of tree.rootNode.descendantsOfType("field_declaration")) {
    const declarator = getVariableDeclarator(field);
    if (!declarator) continue;
    const creation = declarator.value.descendantsOfType("object_creation_expression").find(candidate => {
      const type = candidate.childForFieldName("type");
      return type !== null && typeBaseName(type) === "LiquidBlock";
    });
    if (!creation) continue;
    const access = getFieldAccess(getMethodArguments(creation)[0]);
    if (access?.object === "Fluids") fluids.set(declarator.name, access.field.toLowerCase());
  }
  return fluids;
}

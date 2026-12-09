import { getFieldDeclarators, getMethodArguments, getNumberLiteral, parseJavaSource } from "#core/java";
import type { FoodValue } from "#types/item";

export function parseFoods(source: string | undefined): Map<string, FoodValue> {
  const foods = new Map<string, FoodValue>();
  if (!source) return foods;

  for (const { name, value } of getFieldDeclarators(parseJavaSource(source))) {
    let nutrition = 0;
    let saturationModifier = 0;
    let alwaysEdible = false;
    for (const invocation of value.descendantsOfType("method_invocation")) {
      const method = invocation.childForFieldName("name")?.text;
      const args = getMethodArguments(invocation);
      if (method === "stew" && args.length > 0) {
        nutrition = getNumberLiteral(args[0]) || 0;
        saturationModifier = 0.6;
      } else if (method === "nutrition" && args.length > 0) {
        nutrition = getNumberLiteral(args[0]) || 0;
      } else if (method === "saturationModifier" && args.length > 0) {
        saturationModifier = getNumberLiteral(args[0]) || 0;
      } else if (method === "alwaysEdible") {
        alwaysEdible = true;
      }
    }

    if (nutrition > 0) {
      foods.set(name, {
        nutrition,
        saturation: Math.round(nutrition * saturationModifier * 2 * 100) / 100,
        ...(alwaysEdible ? { alwaysEdible: true } : {}),
      });
    }
  }
  return foods;
}

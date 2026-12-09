import { getMethodArguments, getNumberLiteral, parseJavaSource } from "#core/java";
import type { FeatureModule } from "#core/pipeline/module";
import { parseBaseAttackDamage, parseBaseAttackSpeed } from "#features/items/parsers/game-defaults";
import type { ItemData } from "#types/item";

export interface GameDefaultsData {
  defaultMaxStackSize: number;
  propertiesMethodStackSizes: Map<string, number>;
  baseAttackDamage: number;
  baseAttackSpeed: number;
}

const DURABILITY_METHODS = [
  "durability",
  "sword",
  "spear",
  "tool",
  "pickaxe",
  "axe",
  "hoe",
  "shovel",
  "humanoidArmor",
  "wolfArmor",
  "horseArmor",
  "nautilusArmor",
];

export const gameDefaultsModule: FeatureModule<ItemData> = {
  id: "item.game-defaults",
  group: "item",
  properties: [],
  classes: [
    { key: "item", names: ["net/minecraft/world/item/Item"] },
    { key: "player", names: ["net/minecraft/world/entity/player/Player", "net/minecraft/entity/player/Player"] },
    { key: "attributes", names: ["net/minecraft/world/entity/ai/attributes/Attributes"] },
  ],
  create(ctx) {
    const itemSource = ctx.source("item");
    let defaultMaxStackSize = 64;
    const propertiesMethodStackSizes = new Map<string, number>();
    for (const method of DURABILITY_METHODS) propertiesMethodStackSizes.set(method, 1);

    if (itemSource) {
      const tree = parseJavaSource(itemSource);
      for (const field of tree.rootNode.descendantsOfType("field_declaration")) {
        if (!field.text.includes("DEFAULT_MAX_STACK_SIZE")) continue;
        const declarator = field.namedChildren.find(c => c.type === "variable_declarator");
        const value = getNumberLiteral(declarator?.childForFieldName("value"));
        if (value !== null) defaultMaxStackSize = value;
      }

      const propertiesClass = tree.rootNode
        .descendantsOfType("class_declaration")
        .find(c => c.childForFieldName("name")?.text === "Properties");
      for (const method of propertiesClass?.descendantsOfType("method_declaration") ?? []) {
        const name = method.childForFieldName("name")?.text;
        const body = method.childForFieldName("body");
        if (!name || !body) continue;
        for (const invocation of body.descendantsOfType("method_invocation")) {
          const invoked = invocation.childForFieldName("name")?.text;
          if (invoked === "stacksTo") {
            const value = getNumberLiteral(getMethodArguments(invocation)[0]);
            if (value !== null) propertiesMethodStackSizes.set(name, value);
          } else if (invoked === "durability" || invoked === "tool") {
            propertiesMethodStackSizes.set(name, 1);
          }
        }
      }
    }

    const data: GameDefaultsData = {
      defaultMaxStackSize,
      propertiesMethodStackSizes,
      baseAttackDamage: parseBaseAttackDamage(ctx.source("player")),
      baseAttackSpeed: parseBaseAttackSpeed(ctx.source("attributes")),
    };
    return { data };
  },
};

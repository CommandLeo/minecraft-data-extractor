import { parseJavaSource } from "#core/java";
import { UnsupportedFeature, type FeatureModule } from "#core/pipeline/module";

export interface DyeColorData {
  colors: string[];
}

export const dyeColorModule: FeatureModule<any> = {
  id: "shared.dye-colors",
  group: "shared",
  properties: [],
  classes: [{ key: "colorCollection", names: ["net/minecraft/world/level/block/ColorCollection"] }],
  create(ctx) {
    const colors: string[] = [];
    const source = ctx.source("colorCollection");
    if (source) {
      const tree = parseJavaSource(source);
      for (const field of tree.rootNode.descendantsOfType("field_declaration")) {
        const declarator = field.namedChildren.find(c => c.type === "variable_declarator");
        if (declarator?.childForFieldName("name")?.text !== "VALUES") continue;
        for (const access of field.descendantsOfType("field_access")) {
          if (access.childForFieldName("object")?.text === "DyeColor") {
            const color = access.childForFieldName("field")?.text.toLowerCase();
            if (color) colors.push(color);
          }
        }
      }
    }
    if (colors.length === 0) throw new UnsupportedFeature("ColorCollection has no VALUES entry");
    const data: DyeColorData = { colors };
    return { data };
  },
};

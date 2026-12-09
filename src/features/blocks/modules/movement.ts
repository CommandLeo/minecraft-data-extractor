import type Parser from "tree-sitter";

import { getNumberLiteral } from "#core/java";
import type { FeatureModule } from "#core/pipeline/module";
import { propertyDefault } from "#features/blocks/defaults";
import type { BlockModuleImpl } from "#features/blocks/types";
import type { BlockData, EvaluatedBlockProperties } from "#types/block";

export const movementModule: FeatureModule<BlockData> = {
  id: "block.movement",
  group: "block",
  properties: ["friction", "speedFactor", "jumpFactor", "bounceRestitution", "fallDistanceReduction"],
  create() {
    const impl: BlockModuleImpl = {
      initDefaults(props, parsed) {
        props.friction = propertyDefault(parsed, "friction", 0.6);
        props.speedFactor = propertyDefault(parsed, "speedFactor", 1);
        props.jumpFactor = propertyDefault(parsed, "jumpFactor", 1);
        props.bounceRestitution = propertyDefault(parsed, "bounceRestitution", 0);
        props.fallDistanceReduction = propertyDefault(parsed, "fallDistanceReduction", 0);
      },
      setters: {
        friction: setter("friction"),
        speedFactor: setter("speedFactor"),
        jumpFactor: setter("jumpFactor"),
        bounceRestitution: setter("bounceRestitution"),
        fallDistanceReduction: setter("fallDistanceReduction"),
      },
      apply(row, _ctx, { props }) {
        row.friction = props.friction;
        row.speedFactor = props.speedFactor;
        row.jumpFactor = props.jumpFactor;
        row.bounceRestitution = props.bounceRestitution;
        row.fallDistanceReduction = props.fallDistanceReduction;
      },
    };
    return impl;
  },
};

function setter(property: "friction" | "speedFactor" | "jumpFactor" | "bounceRestitution" | "fallDistanceReduction") {
  return (props: EvaluatedBlockProperties, { args }: { args: Parser.SyntaxNode[] }) => {
    const value = getNumberLiteral(args[0]);
    if (value !== null) props[property] = value;
  };
}

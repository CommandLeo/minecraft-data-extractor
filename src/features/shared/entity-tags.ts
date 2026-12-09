import type { FeatureModule } from "#core/pipeline/module";
import { loadRawTags, resolveTag } from "#core/tags";

export interface EntityTagData {
  undead: Set<string>;
  saddleable: Set<string>;
  cannotBePushedOntoBoats: Set<string>;
  canBreatheUnderwater: Set<string>;
}

const ENTITY_TAG_DIRECTORIES = ["data/minecraft/tags/entity_type/", "data/minecraft/tags/entity_types/"];

export const entityTagModule: FeatureModule<any> = {
  id: "shared.entity-tags",
  group: "shared",
  properties: [],
  create(ctx) {
    const rawTags = loadRawTags(ctx.zip, ENTITY_TAG_DIRECTORIES);
    const data: EntityTagData = {
      undead: new Set(resolveTag(rawTags, "minecraft:undead")),
      saddleable: new Set(resolveTag(rawTags, "minecraft:can_equip_saddle")),
      cannotBePushedOntoBoats: new Set(resolveTag(rawTags, "minecraft:cannot_be_pushed_onto_boats")),
      canBreatheUnderwater: new Set(resolveTag(rawTags, "minecraft:can_breathe_under_water")),
    };
    return { data };
  },
};

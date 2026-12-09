import type Parser from "tree-sitter";

import type { ModuleContext, ModuleImpl } from "#core/pipeline/module";
import type { ItemIdConstants } from "#features/items/parsers/item-id-constants";
import type { ItemData } from "#types/item";

export interface ItemRegistryData {
  ids: ItemIdConstants;
  /** Items.java field name to item id. */
  fields: Map<string, string>;
  /** Blocks.java field name to the block item's item id. */
  blockFields: Map<string, string>;
  /** EntityTypeIds constant name to entity id. */
  entityIds: Map<string, string>;
}

export interface ItemCandidate {
  /** Pure id without the minecraft: namespace. */
  id: string;
  fieldName: string;
  fieldNameLower: string;
  typeText: string;
  variant: { kind: "color"; color: string } | { kind: "weather"; prefix: string } | null;
}

export interface ItemProperties {
  stackSize: number;
  rarity?: string;
  durability?: number;
  enchantable?: boolean;
  fireImmune?: boolean;
  explosionImmune?: boolean;
  brewingFuel?: boolean;
  jukeboxSong?: string;
  villagerFood?: { nutrition: number };
  useCooldown?: number;
  repairItems?: string;
  equippable?: { slot: string };
  hidesWaypoint?: boolean;
  loweredMobVisibilityTargets?: string[];
  food?: import("#types/item").FoodValue;
  compostable?: boolean;
  compostChance?: number;
  compostLevelIncrease?: number;
  cookingFuel?: { burnTime: number };
  weapon?: import("#types/item").WeaponInfo;
  armor?: import("#types/item").ArmorInfo;
}

export interface ItemEvalState {
  candidate: ItemCandidate;
  props: ItemProperties;
  extra: Record<string, unknown>;
}

export interface ItemSetterHandler {
  (
    props: ItemProperties,
    call: { name: string; args: Parser.SyntaxNode[]; node: Parser.SyntaxNode },
    state: ItemEvalState,
    ctx: ModuleContext,
  ): void;
}

export interface ItemModuleImpl extends ModuleImpl<ItemData, ItemEvalState> {
  setters?: Record<string, ItemSetterHandler>;
  initProps?(props: ItemProperties, state: ItemEvalState, ctx: ModuleContext): void;
  finalizeProps?(props: ItemProperties, state: ItemEvalState, ctx: ModuleContext): void;
}

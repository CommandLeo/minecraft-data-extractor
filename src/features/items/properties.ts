import type { PropertyTable } from "#core/pipeline/property";
import type { ItemData } from "#types/item";

/** Ordered metadata for every item output field. */
export const ITEM_PROPERTIES = {
  id: { name: "ID", kind: "string", ids: true },
  name: { name: "Name", kind: "string" },
  stackSize: { name: "Stack size", kind: "number" },
  rarity: {
    name: "Rarity",
    kind: "string",
  },
  enchantable: {
    name: "Enchantable",
    kind: "boolean",
  },
  fireImmune: {
    name: "Fire immune",
    kind: "boolean",
  },
  explosionImmune: {
    name: "Explosion immune",
    kind: "boolean",
  },
  survivalObtainable: {
    name: "Survival obtainable",
    kind: "boolean",
  },
  craftable: {
    name: "Craftable",
    kind: "boolean",
  },
  brewingIngredient: {
    name: "Brewing ingredient",
    kind: "boolean",
  },
  brewingFuel: {
    name: "Brewing fuel",
    kind: "boolean",
  },
  itemTags: {
    name: "Item tags",
    kind: "string[]",
    ids: true,
  },
  sulfurCubeArchetype: {
    nullable: true,
    name: "Sulfur cube archetype",
    kind: "string",
    ids: true,
  },
  creativeTabs: {
    name: "Creative tabs",
    kind: "string[]",
  },
  jukeboxSong: {
    nullable: true,
    name: "Jukebox song",
    kind: "string",
  },
  smeltable: {
    name: "Smeltable",
    kind: "boolean",
  },
  cookingTime: {
    nullable: true,
    name: "Cooking time",
    kind: "number",
    unit: "ticks",
  },
  cookingExperience: {
    nullable: true,
    name: "Cooking experience",
    kind: "number",
  },
  smokerSmeltable: {
    nullable: true,
    name: "Smoker smeltable",
    kind: "boolean",
  },
  blastFurnaceSmeltable: {
    nullable: true,
    name: "Blast furnace smeltable",
    kind: "boolean",
  },
  durability: {
    nullable: true,
    name: "Durability",
    kind: "number",
  },
  villagerFood: {
    name: "Villager food",
    kind: "boolean",
  },
  villagerFoodNutrition: {
    nullable: true,
    name: "Villager food nutrition",
    kind: "number",
  },
  useCooldown: {
    nullable: true,
    name: "Use cooldown",
    kind: "number",
    unit: "seconds",
  },
  repairItems: {
    nullable: true,
    name: "Repair items",
    kind: "string[]",
    ids: true,
  },
  equippable: {
    name: "Equippable",
    kind: "boolean",
  },
  equipmentSlot: {
    nullable: true,
    name: "Equipment slot",
    kind: "string",
  },
  hidesWaypoint: {
    name: "Hides waypoint",
    kind: "boolean",
  },
  loweredMobVisibilityTargets: {
    nullable: true,
    name: "Lowered mob visibility targets",
    kind: "string[]",
    ids: true,
  },
  food: {
    name: "Food",
    kind: "boolean",
  },
  foodNutrition: {
    nullable: true,
    name: "Food nutrition",
    kind: "number",
  },
  foodSaturation: {
    nullable: true,
    name: "Food saturation",
    kind: "number",
  },
  foodAlwaysEdible: {
    nullable: true,
    name: "Always edible",
    kind: "boolean",
  },
  compostable: {
    name: "Compostable",
    kind: "boolean",
  },
  compostChance: {
    nullable: true,
    name: "Compost chance",
    kind: "number",
    unit: "fraction",
  },
  compostLevelIncrease: {
    nullable: true,
    name: "Compost level increase",
    kind: "number",
  },
  cookingFuel: {
    name: "Cooking fuel",
    kind: "boolean",
  },
  cookingBurnTime: {
    nullable: true,
    name: "Cooking burn time",
    kind: "number",
    unit: "ticks",
  },
  weapon: {
    name: "Weapon",
    kind: "boolean",
  },
  weaponType: {
    nullable: true,
    name: "Weapon type",
    kind: "string",
  },
  attackDamage: {
    nullable: true,
    name: "Attack damage",
    kind: "number",
  },
  attackSpeed: {
    nullable: true,
    name: "Attack speed",
    kind: "number",
  },
  armor: {
    name: "Armor",
    kind: "boolean",
  },
  armorDefense: {
    nullable: true,
    name: "Armor defense",
    kind: "number",
  },
  armorToughness: {
    nullable: true,
    name: "Armor toughness",
    kind: "number",
  },
  armorKnockbackResistance: {
    nullable: true,
    name: "Armor knockback resistance",
    kind: "number",
    unit: "fraction",
  },
} satisfies PropertyTable<ItemData>;

export const ITEM_FIELD_ORDER: (keyof ItemData)[] = Object.keys(ITEM_PROPERTIES) as (keyof ItemData)[];

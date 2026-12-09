export interface FoodValue {
  nutrition: number;
  saturation: number;
  alwaysEdible?: boolean;
}

export interface WeaponInfo {
  type: string;
  attackDamage: number;
  attackSpeed: number;
}

export interface ArmorInfo {
  slot: string;
  defense: number;
  toughness?: number;
  knockbackResistance?: number;
}

export interface SmeltableInfo {
  cookingTime: number;
  experience: number;
  smoker: boolean;
  blastFurnace: boolean;
}

export interface ItemData {
  id: string;
  name: string;
  stackSize?: number;
  rarity?: string;
  enchantable?: boolean;
  fireImmune?: boolean;
  explosionImmune?: boolean;
  survivalObtainable?: boolean;
  craftable?: boolean;
  brewingIngredient?: boolean;
  brewingFuel?: boolean;
  itemTags?: string[];
  sulfurCubeArchetype?: string | null;
  creativeTabs?: string[];
  jukeboxSong?: string | null;
  smeltable?: boolean;
  cookingTime?: number | null;
  cookingExperience?: number | null;
  smokerSmeltable?: boolean | null;
  blastFurnaceSmeltable?: boolean | null;
  durability?: number | null;
  villagerFood?: boolean;
  villagerFoodNutrition?: number | null;
  useCooldown?: number | null;
  repairItems?: string[];
  equippable?: boolean;
  equipmentSlot?: string | null;
  hidesWaypoint?: boolean;
  loweredMobVisibilityTargets?: string[];
  food?: boolean;
  foodNutrition?: number | null;
  foodSaturation?: number | null;
  foodAlwaysEdible?: boolean | null;
  compostable?: boolean;
  compostChance?: number | null;
  compostLevelIncrease?: number | null;
  cookingFuel?: boolean;
  cookingBurnTime?: number | null;
  weapon?: boolean;
  weaponType?: string | null;
  attackDamage?: number | null;
  attackSpeed?: number | null;
  armor?: boolean;
  armorDefense?: number | null;
  armorToughness?: number | null;
  armorKnockbackResistance?: number | null;
}

export interface RecipeData {
  craftableItemIds: Set<string>;
  brewingIngredientIds: Set<string>;
  smeltableMap: Map<string, SmeltableInfo>;
  itemTagsMap: Map<string, string[]>;
}

export interface ToolMaterialTier {
  name: string;
  durability: number;
  speed: number;
  attackDamageBonus: number;
  enchantmentValue: number;
  repairItem: string;
}

export interface ArmorMaterialTier {
  name: string;
  durabilityMultiplier: number;
  defense: Record<string, number>;
  enchantmentValue: number;
  toughness: number;
  knockbackResistance: number;
  repairItem: string;
}

export interface ArmorTypeDefinition {
  name: string;
  slot: string;
  unitDurability: number;
}

export interface ClassWeaponAttributes {
  attackDamageBonus: number;
  attackSpeedBonus: number;
}

export interface VersionManifest {
  latest: {
    release: string;
    snapshot: string;
  };
  versions: Array<{
    id: string;
    type: string;
    url: string;
    time: string;
    releaseTime: string;
    sha1: string;
    complianceLevel: number;
  }>;
}

export interface VersionPackage {
  id: string;
  assetIndex?: {
    id: string;
    sha1?: string;
    size?: number;
    totalSize?: number;
    url: string;
  };
  downloads: {
    client?: {
      sha1: string;
      size: number;
      url: string;
    };
    server?: {
      sha1: string;
      size: number;
      url: string;
    };
    [key: string]: unknown;
  };
}

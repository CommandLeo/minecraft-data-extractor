import type { ConditionalValue, NumericSet } from "#types/value";

export type { NumberRange } from "#types/value";

export type MapColorValue = ConditionalValue<string>;
export type LightEmissionValue = ConditionalValue<number>;
export type ConditionalNumber = ConditionalValue<number>;
/** Exact per-state values, a numeric set for runtime values, or a condition map of those. */
export type ComparatorOutputValue = ConditionalValue<NumericSet>;
export type ConditionalBoolean = ConditionalValue<boolean>;

export type PlacementRelation =
  | "below"
  | "above"
  | "north"
  | "east"
  | "south"
  | "west"
  | "sides"
  | "adjacent"
  | "attached";

/** One neighbour check; an absent `relation` means the placed block's own position. */
export interface PlacementTerm {
  relation?: PlacementRelation;
  predicate: string;
  /** The predicate must not hold. Comparisons carry their own operator instead. */
  negated?: boolean;
}

/** ANDed clauses of ORed terms; `null` when the source predicate could not be summarized. */
export type PlacementConditions = ConditionalValue<PlacementTerm[][]> | null;

export type SpawnRule =
  | { kind: "never" }
  | { kind: "always" }
  | { kind: "entities"; ids: string[] }
  | { kind: "fireImmune" };

/** What a block's `neighborChanged` reaction does: no reaction, an immediate shape-only or full
 * neighbour update, a tick-deferred state change, or a block-entity-only change. */
export type RedstoneReaction = "none" | "shape" | "full" | "scheduled" | "block_entity";

export type CollisionExtent = number | number[] | null | "locational";
export type CollisionExtentValue = ConditionalValue<CollisionExtent>;

export interface BlockData {
  id: string;
  name: string;
  destroyTime?: number;
  explosionResistance?: number;
  friction?: number;
  speedFactor?: number;
  jumpFactor?: number;
  bounceRestitution?: number;
  fallDistanceReduction?: number;
  hasCollision?: ConditionalBoolean;
  canOcclude?: boolean;
  legacySolid?: ConditionalBoolean;
  outerCollisionSide?: CollisionExtentValue;
  outerCollisionTop?: CollisionExtentValue;
  outerCollisionBottom?: CollisionExtentValue;
  collisionSide?: CollisionExtentValue;
  collisionTop?: CollisionExtentValue;
  collisionBottom?: CollisionExtentValue;
  fullCube?: ConditionalBoolean;
  topFaceFull?: ConditionalBoolean;
  bottomFaceFull?: ConditionalBoolean;
  sideFaceFull?: ConditionalBoolean;
  topFaceCenter?: ConditionalBoolean;
  bottomFaceCenter?: ConditionalBoolean;
  topFaceRim?: ConditionalBoolean;
  topFaceCollision?: ConditionalBoolean;
  bottomFaceCollision?: ConditionalBoolean;
  sideFaceCollision?: ConditionalBoolean;
  obstructsCactus?: ConditionalBoolean;
  obstructsTreeGrowth?: boolean;
  killsGrass?: ConditionalBoolean;
  liquid?: boolean;
  replaceable?: ConditionalBoolean;
  replaceableByLava?: ConditionalBoolean;
  randomTicks?: ConditionalBoolean;
  spawnable?: ConditionalBoolean;
  spawnableFor?: string[] | null;
  placementConditions?: PlacementConditions;
  pushReaction?: string;
  requiresCorrectToolForDrops?: boolean;
  hasLootTable?: boolean;
  requiresSilkTouch?: boolean;
  existsAsItem?: boolean;
  generatesNaturally?: boolean;
  generatesInStructures?: boolean;
  soundType?: ConditionalValue<string>;
  mapColor?: MapColorValue;
  instrument?: string;
  lightEmission?: LightEmissionValue;
  lightDampening?: ConditionalValue<number>;
  blocksSkylight?: ConditionalBoolean;
  usesShapeForLightOcclusion?: boolean;
  solidRender?: ConditionalBoolean;
  ignitedByLava?: boolean;
  igniteOdds?: number;
  burnOdds?: number;
  xpDrop?: NumericSet;
  contactDamage?: ConditionalValue<number>;
  contactDamageType?: ConditionalValue<string | null>;
  suffocating?: ConditionalBoolean;
  pathfindableLand?: ConditionalBoolean;
  pathfindableWater?: ConditionalBoolean;
  pathfindableAir?: ConditionalBoolean;
  pathType?: ConditionalValue<string>;
  blocksHopperItemPickup?: ConditionalBoolean;
  conductsRedstone?: ConditionalBoolean;
  redirectsRedstoneDust?: boolean | "directional";
  emitsRedstonePower?: boolean;
  redstoneReaction?: RedstoneReaction;
  comparatorOutput?: ComparatorOutputValue | null;
  waterloggable?: boolean;
  washedAwayByFluids?: boolean;
  blocksFluidFlow?: ConditionalBoolean;
  climbable?: boolean;
  resetsFallDamage?: boolean;
  hasBlockEntity?: boolean;
  hasContainer?: boolean;
  fallingBlock?: boolean;
  pushable?: boolean | Record<string, boolean>;
  sticky?: ConditionalValue<boolean> | "partial";
  blockTags?: string[];
  dragonImmune?: boolean;
  witherImmune?: boolean;
  fenceAttachable?: ConditionalBoolean;
  wallAttachable?: ConditionalBoolean;
  paneAttachable?: ConditionalBoolean;
  preferredToolType?: string | null;
  requiredToolTier?: string | null;
}

export interface BlockExtractResult {
  version: string;
  data: {
    blocks: BlockData[];
    mapColors: Record<string, string>;
  };
  features: string[];
  skipped: Record<string, string>;
}

export interface EvaluatedBlockProperties {
  destroyTime: number;
  explosionResistance: number;
  friction: number;
  speedFactor: number;
  jumpFactor: number;
  bounceRestitution: number;
  fallDistanceReduction: number;
  hasCollision: boolean;
  canOcclude: boolean;
  forceSolidOn: boolean;
  forceSolidOff: boolean;
  dynamicShape: boolean;
  liquid: boolean;
  replaceable: boolean;
  randomTicks: boolean;
  spawnRule?: SpawnRule;
  pushReaction: string;
  requiresCorrectToolForDrops: boolean;
  hasLootTable: boolean;
  soundType: string;
  mapColor: MapColorValue;
  instrument: string;
  lightEmission: LightEmissionValue;
  ignitedByLava: boolean;
  suffocating?: ConditionalBoolean;
  isRedstoneConductor?: ConditionalBoolean;
}

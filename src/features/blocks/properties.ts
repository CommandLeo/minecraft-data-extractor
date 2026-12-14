import type { PropertyTable } from "#core/pipeline/property";
import type { BlockData } from "#types/block";

/** Ordered metadata for every block output field. */
export const BLOCK_PROPERTIES = {
  id: { name: "ID", kind: "string", ids: true },
  name: { name: "Name", kind: "string" },
  destroyTime: {
    name: "Destroy time",
    kind: "number",
    unit: "seconds",
  },
  explosionResistance: {
    name: "Explosion resistance",
    kind: "number",
  },
  friction: {
    name: "Friction",
    kind: "number",
  },
  speedFactor: {
    name: "Speed factor",
    kind: "number",
  },
  jumpFactor: {
    name: "Jump factor",
    kind: "number",
  },
  bounceRestitution: {
    name: "Bounce restitution",
    kind: "number",
    unit: "fraction",
  },
  fallDistanceReduction: {
    name: "Fall distance reduction",
    kind: "number",
  },
  hasCollision: {
    name: "Has collision",
    kind: "boolean",
    conditional: true,
  },
  canOcclude: {
    name: "Can occlude",
    kind: "boolean",
  },
  legacySolid: {
    name: "Legacy solid",
    kind: "boolean",
    conditional: true,
  },
  outerCollisionSide: {
    name: "Outer collision side",
    kind: "number",
    unit: "pixels",
    conditional: true,
    literals: ["locational"],
  },
  outerCollisionTop: {
    name: "Outer collision top",
    kind: "number",
    unit: "pixels",
    conditional: true,
  },
  outerCollisionBottom: {
    name: "Outer collision bottom",
    kind: "number",
    unit: "pixels",
    conditional: true,
  },
  collisionSide: {
    name: "Collision side",
    kind: "number",
    unit: "pixels",
    conditional: true,
    literals: ["locational"],
  },
  collisionTop: {
    name: "Collision top",
    kind: "number",
    unit: "pixels",
    conditional: true,
  },
  collisionBottom: {
    name: "Collision bottom",
    kind: "number",
    unit: "pixels",
    conditional: true,
  },
  fullCube: {
    name: "Full cube",
    kind: "boolean",
    conditional: true,
  },
  topFaceFull: {
    name: "Top face full",
    kind: "boolean",
    conditional: true,
  },
  bottomFaceFull: {
    name: "Bottom face full",
    kind: "boolean",
    conditional: true,
  },
  sideFaceFull: {
    name: "Side face full",
    kind: "boolean",
    conditional: true,
  },
  topFaceCenter: {
    name: "Top face center",
    kind: "boolean",
    conditional: true,
  },
  bottomFaceCenter: {
    name: "Bottom face center",
    kind: "boolean",
    conditional: true,
  },
  topFaceRim: {
    name: "Top face rim",
    kind: "boolean",
    conditional: true,
  },
  topFaceCollision: {
    name: "Top face collision",
    kind: "boolean",
    conditional: true,
  },
  bottomFaceCollision: {
    name: "Bottom face collision",
    kind: "boolean",
    conditional: true,
  },
  sideFaceCollision: {
    name: "Side face collision",
    kind: "boolean",
    conditional: true,
  },
  obstructsCactus: {
    name: "Obstructs cactus",
    kind: "boolean",
    conditional: true,
  },
  obstructsTreeGrowth: {
    name: "Obstructs tree growth",
    kind: "boolean",
  },
  killsGrass: {
    name: "Kills grass",
    kind: "boolean",
    conditional: true,
  },
  liquid: { name: "Liquid", kind: "boolean" },
  replaceable: {
    name: "Replaceable",
    kind: "boolean",
    conditional: true,
  },
  replaceableByLava: {
    name: "Replaceable by lava",
    kind: "boolean",
    conditional: true,
  },
  randomTicks: {
    name: "Random ticks",
    kind: "boolean",
    conditional: true,
  },
  spawnable: {
    name: "Spawnable",
    kind: "boolean",
    conditional: true,
  },
  spawnableFor: {
    name: "Spawnable for",
    kind: "string[]",
    nullable: true,
    ids: true,
  },
  placementConditions: {
    name: "Placement conditions",
    kind: "object",
    conditional: true,
    nullable: true,
    ids: true,
  },
  pushReaction: {
    name: "Push reaction",
    kind: "string",
  },
  requiresCorrectToolForDrops: {
    name: "Requires correct tool",
    kind: "boolean",
  },
  hasLootTable: {
    name: "Has loot table",
    kind: "boolean",
  },
  requiresSilkTouch: {
    name: "Requires silk touch",
    kind: "boolean",
  },
  existsAsItem: {
    name: "Exists as item",
    kind: "boolean",
  },
  generatesNaturally: {
    name: "Generates naturally",
    kind: "boolean",
  },
  generatesInStructures: {
    name: "Generates in structures",
    kind: "boolean",
  },
  soundType: {
    name: "Sound type",
    kind: "string",
    conditional: true,
  },
  mapColor: {
    name: "Map color",
    kind: "string",
    conditional: true,
  },
  instrument: {
    name: "Instrument",
    kind: "string",
  },
  lightEmission: {
    name: "Light emission",
    kind: "number",
    conditional: true,
  },
  lightDampening: {
    name: "Light dampening",
    kind: "number",
    conditional: true,
  },
  blocksSkylight: {
    name: "Blocks skylight",
    kind: "boolean",
    conditional: true,
  },
  usesShapeForLightOcclusion: {
    name: "Uses shape for light occlusion",
    kind: "boolean",
  },
  solidRender: {
    name: "Solid render",
    kind: "boolean",
    conditional: true,
  },
  ignitedByLava: {
    name: "Ignited by lava",
    kind: "boolean",
  },
  igniteOdds: {
    name: "Ignite odds",
    kind: "number",
  },
  burnOdds: {
    name: "Burn odds",
    kind: "number",
  },
  xpDrop: {
    name: "XP drop",
    kind: "number",
    unit: "points",
    range: true,
  },
  contactDamage: {
    name: "Contact damage",
    kind: "number",
    unit: "health",
    conditional: true,
  },
  contactDamageType: {
    name: "Contact damage type",
    kind: "string",
    nullable: true,
    conditional: true,
  },
  suffocating: {
    name: "Suffocating",
    kind: "boolean",
    conditional: true,
  },
  pathfindableLand: {
    name: "Pathfindable (land)",
    kind: "boolean",
    conditional: true,
  },
  pathfindableWater: {
    name: "Pathfindable (water)",
    kind: "boolean",
    conditional: true,
  },
  pathfindableAir: {
    name: "Pathfindable (air)",
    kind: "boolean",
    conditional: true,
  },
  pathType: {
    name: "Path type",
    kind: "string",
    conditional: true,
  },
  blocksHopperItemPickup: {
    name: "Blocks hopper item pickup",
    kind: "boolean",
    conditional: true,
  },
  conductsRedstone: {
    name: "Conducts redstone",
    kind: "boolean",
    conditional: true,
  },
  redirectsRedstoneDust: {
    name: "Redirects redstone dust",
    kind: "boolean",
    conditional: true,
    literals: ["directional"],
  },
  emitsRedstonePower: {
    name: "Emits redstone power",
    kind: "boolean",
  },
  redstoneReaction: {
    name: "Redstone reaction",
    kind: "string",
  },
  comparatorOutput: {
    name: "Comparator output",
    kind: "number",
    conditional: true,
    range: true,
  },
  waterloggable: {
    name: "Waterloggable",
    kind: "boolean",
  },
  washedAwayByFluids: {
    name: "Washed away by fluids",
    kind: "boolean",
  },
  blocksFluidFlow: {
    name: "Blocks fluid flow",
    kind: "boolean",
    conditional: true,
  },
  climbable: {
    name: "Climbable",
    kind: "boolean",
  },
  resetsFallDamage: {
    name: "Resets fall damage",
    kind: "boolean",
  },
  hasBlockEntity: {
    name: "Has block entity",
    kind: "boolean",
  },
  hasContainer: {
    name: "Has container",
    kind: "boolean",
  },
  fallingBlock: {
    name: "Falling block",
    kind: "boolean",
  },
  pushable: {
    name: "Pushable",
    kind: "boolean",
    conditional: true,
  },
  sticky: {
    name: "Sticky",
    kind: "boolean",
    conditional: true,
    literals: ["partial"],
  },
  blockTags: {
    name: "Block tags",
    kind: "string[]",
    ids: true,
  },
  dragonImmune: {
    name: "Dragon immune",
    kind: "boolean",
  },
  witherImmune: {
    name: "Wither immune",
    kind: "boolean",
  },
  fenceAttachable: {
    name: "Fence attachable",
    kind: "boolean",
    conditional: true,
  },
  wallAttachable: {
    name: "Wall attachable",
    kind: "boolean",
    conditional: true,
  },
  paneAttachable: {
    name: "Pane attachable",
    kind: "boolean",
    conditional: true,
  },
  preferredToolType: {
    nullable: true,
    name: "Preferred tool type",
    kind: "string",
  },
  requiredToolTier: {
    nullable: true,
    name: "Required tool tier",
    kind: "string",
  },
} satisfies PropertyTable<BlockData>;

export const BLOCK_FIELD_ORDER: (keyof BlockData)[] = Object.keys(BLOCK_PROPERTIES) as (keyof BlockData)[];

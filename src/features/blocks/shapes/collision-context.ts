export type CollisionContextKind =
  | "empty"
  | "above"
  | "above_leather_boots"
  | "above_walkable_mob"
  | "above_falling_block"
  | "falling"
  | "level"
  | "below"
  | "placement";

export interface EntityProfile {
  living: boolean;
  leatherBoots: boolean;
  walkableMob: boolean;
  fallingBlock: boolean;
  fallDistance: number;
}

interface CollisionScenario {
  entityBottom: number;
  descending: boolean;
  placement: boolean;
  entity: EntityProfile | null;
  /** CollisionContext.empty() ignores the position and returns the caller's default from isAbove. */
  isAboveDefault?: boolean;
  /** EntityCollisionContext.Empty is still an EntityCollisionContext. */
  entityContext?: boolean;
}

const DEFAULT_ENTITY: EntityProfile = {
  living: false,
  leatherBoots: false,
  walkableMob: false,
  fallingBlock: false,
  fallDistance: 0,
};

const SCENARIOS: Record<CollisionContextKind, CollisionScenario> = {
  empty: {
    entityBottom: -Number.MAX_VALUE,
    descending: false,
    placement: false,
    entity: null,
    isAboveDefault: true,
    entityContext: true,
  },
  above: { entityBottom: 16, descending: false, placement: false, entity: DEFAULT_ENTITY },
  above_leather_boots: {
    entityBottom: 16,
    descending: false,
    placement: false,
    entity: { ...DEFAULT_ENTITY, living: true, leatherBoots: true },
  },
  above_walkable_mob: {
    entityBottom: 16,
    descending: false,
    placement: false,
    entity: { ...DEFAULT_ENTITY, living: true, walkableMob: true },
  },
  above_falling_block: {
    entityBottom: 16,
    descending: false,
    placement: false,
    entity: { ...DEFAULT_ENTITY, fallingBlock: true },
  },
  falling: {
    entityBottom: 16,
    descending: false,
    placement: false,
    entity: { ...DEFAULT_ENTITY, fallDistance: 3 },
  },
  level: { entityBottom: 0, descending: false, placement: false, entity: DEFAULT_ENTITY },
  below: { entityBottom: -1, descending: true, placement: false, entity: DEFAULT_ENTITY },
  placement: { entityBottom: 0, descending: false, placement: true, entity: null },
};

export const POSITIONAL_COLLISION_CONTEXTS: CollisionContextKind[] = ["above", "level", "below", "placement"];

export const ENTITY_COLLISION_CONTEXTS: CollisionContextKind[] = [
  "above_leather_boots",
  "above_walkable_mob",
  "above_falling_block",
  "falling",
];

export function collisionScenario(kind: CollisionContextKind): CollisionScenario {
  return SCENARIOS[kind];
}

import type { ClassHierarchy } from "#core/classfile";
import type { ModuleImpl } from "#core/pipeline/module";
import type { EntityData } from "#types/entity";

export interface EntityCandidate {
  /** Pure id without the minecraft: namespace. */
  id: string;
  fieldName: string;
  /** Simple name of the entity implementation class. */
  implClass: string;
  /** Internal name resolved from the JAR, when the class exists. */
  internalClass: string | null;
  width: number;
  height: number;
  eyeHeight: number;
  category: string;
  fireImmune: boolean;
  summonable: boolean;
  savedOnReload: boolean;
  /** Block tags from `.immuneTo(BlockTags.X)`, without the minecraft: namespace. */
  hazardTags: string[];
}

export interface Dimensions {
  width: number;
  height: number;
  eyeHeight: number;
}

export interface EntityRowState {
  candidate: EntityCandidate;
}

export interface EntityRegistryData {
  hierarchy: ClassHierarchy;
  /** EntityTypeIds constant name to actual entity id. */
  entityIds: Map<string, string>;
  /** EntityTypes.java field name to actual entity id. */
  fieldIds: Map<string, string>;
}

export type EntityModuleImpl = ModuleImpl<EntityData, EntityRowState>;

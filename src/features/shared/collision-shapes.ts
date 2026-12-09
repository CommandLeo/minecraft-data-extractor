import { getClassHierarchy, readJavaClassHeader } from "#core/classfile";
import type { ClassRef, FeatureModule } from "#core/pipeline/module";
import type { Jar } from "#core/zip";

const BLOCK_PREFIX = "net/minecraft/world/level/block/";
const BASE_BEHAVIOUR = `${BLOCK_PREFIX}state/BlockBehaviour`;
const WATERLOGGED_INTERFACE = `${BLOCK_PREFIX}SimpleWaterloggedBlock`;
/** Methods the shape evaluator reads; `getLightDampening` feeds block.grass, `getBlockSupportShape` feeds block.connections. */
const SHAPE_METHODS = [
  "getShape",
  "getCollisionShape",
  "getOcclusionShape",
  "getBlockSupportShape",
  "getLightDampening",
];
const EXTRA_CLASSES = [
  `${BLOCK_PREFIX}state/properties/BlockStateProperties`,
  `${BLOCK_PREFIX}state/BlockBehaviour`,
  `${BLOCK_PREFIX}Block`,
  `${BLOCK_PREFIX}HorizontalDirectionalBlock`,
  `${BLOCK_PREFIX}PipeBlock`,
  `${BLOCK_PREFIX}RotatedPillarBlock`,
  `${BLOCK_PREFIX}Blocks`,
];

/** Shared decompiled sources for every block module that evaluates shapes, ticks or spawn rules. */
export const collisionShapesClassModule: FeatureModule<any> = {
  id: "shared.collision-shapes",
  group: "shared",
  properties: [],
  classes: ({ zip }) => collisionShapeClassRefs(zip),
  create: () => ({}),
};

export function collisionShapeClassRefs(zip: Jar): ClassRef[] {
  const refs = new Map<string, ClassRef>();
  const add = (internal: string) => {
    if (refs.has(internal) || !zip.getEntry(`${internal}.class`)) return;
    refs.set(internal, { key: internal, names: [internal] });
  };

  const hierarchy = getClassHierarchy(zip, BLOCK_PREFIX);
  for (const [name] of hierarchy.entries()) {
    let current: string | null = name;
    let shaped = false;
    while (current && current.startsWith(BLOCK_PREFIX)) {
      const header = readJavaClassHeader(zip, current);
      if (!header) break;
      // BlockBehaviour declares the base implementations; inheriting those is not an override.
      if (current !== BASE_BEHAVIOUR && SHAPE_METHODS.some(method => header.methodNames.has(method))) {
        shaped = true;
        break;
      }
      current = header.superClass;
    }
    // block.grass reads the waterlogged state from the schema even for full blocks.
    if (!shaped && !hierarchy.implementsInterface(name, WATERLOGGED_INTERFACE)) continue;
    current = name;
    while (current && current.startsWith(BLOCK_PREFIX)) {
      add(current);
      current = readJavaClassHeader(zip, current)?.superClass ?? null;
    }
  }

  for (const internal of EXTRA_CLASSES) add(internal);
  return [...refs.values()];
}

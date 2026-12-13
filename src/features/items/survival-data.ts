/**
 * Base set of item IDs that cannot be obtained in survival mode.
 * Maintained manually based on Minecraft survival availability rules.
 */
const BASE_UNOBTAINABLE_ITEMS = new Set<string>([
  "air",
  "bedrock",
  "budding_amethyst",
  "petrified_oak_slab",
  "chorus_plant",
  "spawner",
  "farmland",
  "reinforced_deepslate",
  "end_portal_frame",
  "command_block",
  "barrier",
  "light",
  "dirt_path",
  "repeating_command_block",
  "chain_command_block",
  "structure_void",
  "structure_block",
  "jigsaw",
  "player_head",
  "command_block_minecart",
  "knowledge_book",
  "debug_stick",
  "frogspawn",
  "trial_spawner",
  "vault",
  "test_block",
  "test_instance_block",
]);

export function isSurvivalObtainable(itemId: string): boolean {
  const pureId = itemId.startsWith("minecraft:") ? itemId.slice("minecraft:".length) : itemId;

  if (BASE_UNOBTAINABLE_ITEMS.has(pureId)) {
    return false;
  }

  // Infested blocks (e.g. infested_stone, infested_cobblestone, etc.)
  if (pureId.includes("infested")) {
    return false;
  }

  // Spawn eggs (e.g. zombie_spawn_egg, bat_spawn_egg, etc.)
  if (pureId.includes("spawn_egg")) {
    return false;
  }

  return true;
}

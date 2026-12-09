import { afterEach, describe, expect, test } from "bun:test";

import { configureLog } from "#core/log";
import type { ModuleContext, ModuleImpl } from "#core/pipeline/module";
import { extractEntityRows } from "#features/entities/extract";
import { ridesInBoats } from "#features/entities/modules/traits";
import { leaderHealthRange } from "#features/entities/modules/variants";
import { parseAttributeDefaults, parseAttributeFactory } from "#features/entities/parsers/attributes";
import {
  alwaysReturnsFalse,
  callsMethod,
  callsWithTrue,
  controlsPlayer,
  parseBreatheOverride,
  parseLeashable,
  returnsTrue,
} from "#features/entities/parsers/behavior";
import { defaultBabyDimensions, parseBabyDimensions } from "#features/entities/parsers/dimensions";
import { hasAnimalXp, parseXpReward } from "#features/entities/parsers/experience";
import { hasRandomizedHealth, parseDefaultAttributes, parseMaxHealth } from "#features/entities/parsers/health";
import { parseEntityTypes } from "#features/entities/registry";
import type { EntityRowState } from "#features/entities/types";
import type { EntityData } from "#types/entity";

const base = { width: 0.6, height: 1.95, eyeHeight: 1.74 };

describe("entity registry", () => {
  test("parses ids, dimensions, categories and implementation classes", () => {
    const types = parseEntityTypes(
      `
        public class EntityTypes {
          public static final EntityType<Zombie> ZOMBIE = register(
            EntityTypeIds.ZOMBIE,
            Builder.of(Zombie::new, MobCategory.MONSTER).sized(0.6F, 1.95F).eyeHeight(1.74F).notInPeaceful()
          );
          public static final EntityType<Boat> OAK_BOAT = register(
            EntityTypeIds.OAK_BOAT,
            Builder.of(boatFactory(() -> Items.OAK_BOAT), MobCategory.MISC).sized(1.375F, 0.5625F)
          );
        }
      `,
      new Map([
        ["ZOMBIE", "zombie"],
        ["OAK_BOAT", "oak_boat"],
      ]),
      new Map(),
    );

    expect(types).toEqual([
      {
        id: "zombie",
        fieldName: "ZOMBIE",
        implClass: "Zombie",
        width: 0.6,
        height: 1.95,
        eyeHeight: 1.74,
        category: "monster",
        fireImmune: false,
        summonable: true,
        savedOnReload: true,
        hazardTags: [],
      },
      {
        id: "oak_boat",
        fieldName: "OAK_BOAT",
        implClass: "Boat",
        width: 1.375,
        height: 0.5625,
        eyeHeight: 0.478125,
        category: "misc",
        fireImmune: false,
        summonable: true,
        savedOnReload: true,
        hazardTags: [],
      },
    ]);
  });

  test("reads qualified entity types and implementation classes", () => {
    const types = parseEntityTypes(
      `
        public class EntityTypes {
          public static final net.minecraft.world.entity.EntityType<net.minecraft.world.entity.monster.Zombie> ZOMBIE = register(
            EntityTypeIds.ZOMBIE,
            Builder.of(net.minecraft.world.entity.monster.Zombie::new, MobCategory.MONSTER).sized(0.6F, 1.95F)
          );
        }
      `,
      new Map([["ZOMBIE", "zombie"]]),
      new Map(),
    );

    expect(types[0]?.implClass).toBe("Zombie");
  });

  test("reads legacy string ids", () => {
    expect(
      parseEntityTypes(
        `
          public class EntityType {
            public static final EntityType<Zombie> ZOMBIE = register(
              "zombie",
              EntityType.Builder.of(Zombie::new, MobCategory.MONSTER).sized(0.6F, 1.95F)
            );
          }
        `,
        new Map(),
        new Map(),
      ),
    ).toMatchObject([{ id: "zombie", implClass: "Zombie" }]);
  });
});

describe("entity health", () => {
  const defaults = `
    public class DefaultAttributes {
      private static final Map<EntityType<? extends LivingEntity>, AttributeSupplier> SUPPLIERS = ImmutableMap.builder()
        .put(EntityTypes.ALLAY, Allay.createAttributes().build())
        .put(EntityTypes.PHANTOM, Monster.createMonsterAttributes().build())
        .put(EntityTypes.DONKEY, AbstractChestedHorse.createBaseChestedHorseAttributes().build());
    }
  `;

  test("maps entities to their attribute factory methods", () => {
    const entries = parseDefaultAttributes(
      defaults,
      new Map([
        ["ALLAY", "allay"],
        ["PHANTOM", "phantom"],
        ["DONKEY", "donkey"],
      ]),
    );
    expect(entries.get("allay")).toEqual({ className: "Allay", methodName: "createAttributes" });
    expect(entries.get("phantom")).toEqual({ className: "Monster", methodName: "createMonsterAttributes" });
    expect(entries.get("donkey")).toEqual({
      className: "AbstractChestedHorse",
      methodName: "createBaseChestedHorseAttributes",
    });
  });

  test("reads explicit max health", () => {
    const source = `
      public class Wolf {
        public static Builder createAttributes() {
          return Animal.createAnimalAttributes()
            .add(Attributes.MOVEMENT_SPEED, 0.3F)
            .add(Attributes.MAX_HEALTH, 8.0);
        }
      }
    `;
    expect(parseMaxHealth(source, "createAttributes")).toBe(8);
  });

  test("returns null when max health is not declared", () => {
    expect(
      parseMaxHealth(
        "public class Zombie { public static Builder createAttributes() { return Monster.createMonsterAttributes(); } }",
        "createAttributes",
      ),
    ).toBeNull();
  });

  test("detects randomized horse-family health", () => {
    expect(
      hasRandomizedHealth(`
        public class Horse {
          protected void randomizeAttributes(RandomSource random) {
            this.getAttribute(Attributes.MAX_HEALTH).setBaseValue(generateMaxHealth(random::nextInt));
          }
        }
      `),
    ).toBe(true);
    expect(
      hasRandomizedHealth(`
        public class SkeletonHorse {
          public static Builder createAttributes() {
            return createBaseHorseAttributes().add(Attributes.MAX_HEALTH, 15.0);
          }
        }
      `),
    ).toBe(false);
  });

  test("scales the leader zombie bonus from the base health", () => {
    expect(leaderHealthRange(20)).toEqual([40, 100]);
    expect(leaderHealthRange(24)).toEqual([48, 120]);
  });
});

describe("baby dimensions", () => {
  test("reads a literal BABY_DIMENSIONS constant", () => {
    expect(
      parseBabyDimensions(
        "class Zombie { private static final EntityDimensions BABY_DIMENSIONS = EntityDimensions.scalable(0.49F, 0.98F).withEyeHeight(0.775F); }",
        base,
      ),
    ).toEqual({ width: 0.49, height: 0.98, eyeHeight: 0.775 });
  });

  test("reads a qualified EntityDimensions type", () => {
    expect(
      parseBabyDimensions(
        "class Zombie { private static final net.minecraft.world.entity.EntityDimensions BABY_DIMENSIONS = EntityDimensions.scalable(0.49F, 0.98F).withEyeHeight(0.775F); }",
        base,
      ),
    ).toEqual({ width: 0.49, height: 0.98, eyeHeight: 0.775 });
  });

  test("scales referenced entity type dimensions", () => {
    expect(
      parseBabyDimensions(
        "class Horse { private static final EntityDimensions BABY_DIMENSIONS = EntityTypes.HORSE.getDimensions().withAttachments(EntityAttachments.builder()).scale(0.7F); }",
        base,
      ),
    ).toEqual({ width: 0.6 * 0.7, height: 1.95 * 0.7, eyeHeight: 1.74 * 0.7 });
  });

  test("prefers the standing pose constant", () => {
    expect(
      parseBabyDimensions(
        `class Camel {
          private static final EntityDimensions BABY_STANDING_DIMENSIONS = EntityDimensions.scalable(0.95F, 1.4F).withEyeHeight(1.38F);
          private static final EntityDimensions BABY_SITTING_DIMENSIONS = EntityDimensions.scalable(0.95F, 0.425F).withEyeHeight(0.41F);
        }`,
        base,
      ),
    ).toEqual({ width: 0.95, height: 1.4, eyeHeight: 1.38 });
  });

  test("falls back to the default age scale", () => {
    expect(defaultBabyDimensions(base)).toEqual({ width: 0.3, height: 0.975, eyeHeight: 0.87 });
  });
});

describe("boat access", () => {
  test("requires a living, pushable entity that fits and is not excluded", () => {
    expect(ridesInBoats(true, false, 0.6, true)).toBe(true);
    expect(ridesInBoats(false, false, 0.6, true)).toBe(false);
    expect(ridesInBoats(true, true, 0.6, true)).toBe(false);
    expect(ridesInBoats(true, false, 0.6, false)).toBe(false);
    expect(ridesInBoats(true, false, 1.375, true)).toBe(false);
    expect(ridesInBoats(true, false, 1.375 - 0.0001, true)).toBe(true);
  });
});

describe("entity builder flags", () => {
  test("reads fire immunity, summon/save flags and hazard tags", () => {
    expect(
      parseEntityTypes(
        `
          public class EntityTypes {
            public static final EntityType<Fox> FOX = register(
              EntityTypeIds.FOX,
              Builder.of(Fox::new, MobCategory.CREATURE)
                .fireImmune()
                .noSave()
                .noSummon()
                .immuneTo(BlockTags.FOX_IMMUNE_TO)
                .sized(0.6F, 0.7F)
            );
          }
        `,
        new Map([["FOX", "fox"]]),
        new Map([["FOX_IMMUNE_TO", "fox_immune_to"]]),
      ),
    ).toMatchObject([
      {
        fireImmune: true,
        savedOnReload: false,
        summonable: false,
        hazardTags: ["fox_immune_to"],
      },
    ]);
  });
});

describe("entity attributes", () => {
  test("reads attribute defaults", () => {
    const defaults = parseAttributeDefaults(`
      public class Attributes {
        public static final Holder<Attribute> ARMOR = register("armor", new RangedAttribute("attribute.name.armor", 0.0, 0.0, 30.0));
        public static final Holder<Attribute> MAX_HEALTH = register("max_health", new RangedAttribute("attribute.name.max_health", 20.0, 1.0, 1024.0));
        public static final Holder<Attribute> STEP_HEIGHT = register("step_height", new RangedAttribute("attribute.name.step_height", 0.6, 0.0, 10.0));
      }
    `);
    expect(defaults.get("ARMOR")).toBe(0);
    expect(defaults.get("MAX_HEALTH")).toBe(20);
    expect(defaults.get("STEP_HEIGHT")).toBe(0.6);
  });

  test("reads qualified RangedAttribute types", () => {
    const defaults = parseAttributeDefaults(`
      public class Attributes {
        public static final Holder<Attribute> MAX_HEALTH = register("max_health", new net.minecraft.world.entity.ai.attributes.RangedAttribute("attribute.name.max_health", 20.0, 1.0, 1024.0));
      }
    `);
    expect(defaults.get("MAX_HEALTH")).toBe(20);
  });

  test("reads a chained attribute factory", () => {
    expect(
      parseAttributeFactory(
        `
        public class Zombie {
          public static Builder createAttributes() {
            return Monster.createMonsterAttributes()
              .add(Attributes.FOLLOW_RANGE, 35.0)
              .add(Attributes.ATTACK_DAMAGE, 3.0)
              .add(Attributes.ARMOR, 2.0);
          }
        }
      `,
        "createAttributes",
      ),
    ).toEqual({
      baseObject: "Monster",
      baseName: "createMonsterAttributes",
      adds: [
        { attribute: "FOLLOW_RANGE", value: 35 },
        { attribute: "ATTACK_DAMAGE", value: 3 },
        { attribute: "ARMOR", value: 2 },
      ],
    });
  });
});

describe("entity behavior", () => {
  test("reads leash overrides", () => {
    expect(parseLeashable("class Mob { public boolean canBeLeashed() { return !(this instanceof Enemy); } }")).toBe(
      "enemy",
    );
    expect(parseLeashable("class TamableAnimal { public boolean canBeLeashed() { return true; } }")).toBe(true);
    expect(parseLeashable("class AbstractVillager { public boolean canBeLeashed() { return false; } }")).toBe(false);
    expect(parseLeashable("class SulfurCube { public boolean canBeLeashed() { return this.hasBodyItem(); } }")).toBe(
      "hasBodyItem",
    );
  });

  test("reads breathe overrides as conditions", () => {
    expect(
      parseBreatheOverride(
        "class SulfurCube { public boolean canBreatheUnderwater() { return this.hasBodyItem() || super.canBreatheUnderwater(); } }",
        false,
      ),
    ).toEqual({ "hasBodyItem=false": false, "hasBodyItem=true": true });
    expect(
      parseBreatheOverride(
        "class HappyGhast { public boolean canBreatheUnderwater() { return this.isBaby() ? true : super.canBreatheUnderwater(); } }",
        false,
      ),
    ).toEqual({ "baby=false": false, "baby=true": true });
  });

  test("detects constant-false overrides", () => {
    expect(alwaysReturnsFalse("class ArmorStand { public boolean isPushable() { return false; } }", "isPushable")).toBe(
      true,
    );
    expect(
      alwaysReturnsFalse(
        "class AbstractHorse { public boolean isPushable() { return !this.isVehicle(); } }",
        "isPushable",
      ),
    ).toBe(false);
    expect(
      alwaysReturnsFalse(
        "class Conditional { public boolean isPushable() { if (this.x) return false; return true; } }",
        "isPushable",
      ),
    ).toBe(false);
  });

  test("detects player-controlled methods", () => {
    expect(
      controlsPlayer(
        "class HappyGhast { public LivingEntity getControllingPassenger() { return this.isWearingBodyArmor() && this.getFirstPassenger() instanceof Player player ? player : super.getControllingPassenger(); } }",
      ),
    ).toBe(true);
    expect(
      controlsPlayer(
        "class Mob { public LivingEntity getControllingPassenger() { Entity first = this.getFirstPassenger(); return first instanceof Mob mob ? mob : null; } }",
      ),
    ).toBe(false);
  });

  test("detects sensitive-water overrides and door/loot calls", () => {
    expect(
      returnsTrue("class SnowGolem { public boolean isSensitiveToWater() { return true; } }", "isSensitiveToWater"),
    ).toBe(true);
    expect(
      callsWithTrue(
        "class Villager { void init() { this.getNavigation().setCanOpenDoors(true); } }",
        "setCanOpenDoors",
      ),
    ).toBe(true);
    expect(
      callsMethod(
        "class Zombie { void init() { this.setCanPickUpLoot(random.nextFloat() < 0.55F); } }",
        "setCanPickUpLoot",
      ),
    ).toBe(true);
  });
});

describe("entity xp", () => {
  test("reads constant xp rewards", () => {
    expect(parseXpReward("class Monster { Monster() { this.xpReward = 5; } }")).toBe(5);
  });

  test("detects the animal 1-3 range without matching equipment bonuses", () => {
    expect(
      hasAnimalXp(
        "class Animal { protected int getBaseExperienceReward(ServerLevel level) { return 1 + this.random.nextInt(3); } }",
      ),
    ).toBe(true);
    expect(
      hasAnimalXp(
        "class Mob { protected int getBaseExperienceReward(ServerLevel level) { int result = this.xpReward; result += 1 + this.random.nextInt(3); return result; } }",
      ),
    ).toBe(false);
  });
});

describe("entity extraction", () => {
  afterEach(() => configureLog({ mode: "text" }));

  test("closes the progress bar when a module throws", () => {
    configureLog({ mode: "off" });
    const calls: string[] = [];
    const data: Record<string, unknown> = {
      "entity.registry": {
        hierarchy: { internalName: () => "net/minecraft/world/entity/monster/Zombie" },
        entityIds: new Map([["ZOMBIE", "zombie"]]),
      },
      "shared.tag-ids": { ids: { blocks: new Map() } },
    };
    const ctx = {
      source: () =>
        `public class EntityTypes {
          public static final EntityType<Zombie> ZOMBIE = register(
            EntityTypeIds.ZOMBIE,
            Builder.of(Zombie::new, MobCategory.MONSTER).sized(0.6F, 1.95F).eyeHeight(1.74F)
          );
        }`,
      data: (key: string) => data[key],
      zip: {},
      lang: { "entity.minecraft.zombie": "Zombie" },
      progress: () => ({
        update: () => {},
        close: () => calls.push("close"),
        done: () => calls.push("done"),
      }),
    } as unknown as ModuleContext;
    const impls = new Map([
      [
        "boom",
        {
          apply: () => {
            throw new Error("boom");
          },
        },
      ],
    ]) as unknown as Map<string, ModuleImpl<EntityData, EntityRowState>>;

    expect(() => extractEntityRows(ctx, impls)).toThrow("boom");
    expect(calls).toEqual(["close"]);
  });
});

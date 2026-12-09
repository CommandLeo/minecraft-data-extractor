import { describe, expect, test } from "bun:test";

import { parseEntityTypeIds } from "#features/entities/parsers/entity-ids";
import { parseEntityTypeFieldIds } from "#features/shared/id-constants";

const entityTypeIdsSource = `
class EntityTypeIds {
  public static final ResourceKey<EntityType<?>> CHICKEN = create("chicken");
  public static final ResourceKey<EntityType<?>> GLOW_ITEM_FRAME = create("glow_item_frame");
}
`;

const entityTypesSource = `
class EntityTypes {
  public static final EntityType<Chicken> CHICKEN = register(
    EntityTypeIds.CHICKEN,
    EntityType.Builder.of(Chicken::new, MobCategory.CREATURE)
  );
  public static final EntityType<GlowItemFrame> GLOW_ITEM_FRAME = register(
    EntityTypeIds.GLOW_ITEM_FRAME,
    EntityType.Builder.of(GlowItemFrame::new, MobCategory.MISC)
  );
}
`;

describe("entity id constants", () => {
  test("maps EntityTypes fields through EntityTypeIds", () => {
    const ids = parseEntityTypeIds(entityTypeIdsSource);
    const fields = parseEntityTypeFieldIds(entityTypesSource, ids);

    expect(fields.get("CHICKEN")).toBe("chicken");
    expect(fields.get("GLOW_ITEM_FRAME")).toBe("glow_item_frame");
  });
});

import { describe, expect, it } from "vitest";
import { catalogItemId, catalogOptionsForParent, createDefaultCatalog } from "./catalog";
import type { CatalogItem } from "./types";

describe("relational catalog", () => {
  it("seeds known company and system relationships", () => {
    const catalog = createDefaultCatalog("2026-08-16T00:00:00.000Z");
    const gamesWorkshop = catalog.find((item) => item.id === catalogItemId("manufacturer", "Games Workshop"));
    const warhammer40k = catalog.find((item) => item.id === catalogItemId("gameSystem", "40k"));
    const battletech = catalog.find((item) => item.id === catalogItemId("gameSystem", "Battletech"));

    expect(warhammer40k?.parentId).toBe(gamesWorkshop?.id);
    expect(battletech?.parentId).toBe(catalogItemId("manufacturer", "Catalyst"));
  });

  it("returns linked and unassigned choices but excludes another parent's children", () => {
    const base = { source: "user", createdAt: "now", updatedAt: "now" } as const;
    const items: CatalogItem[] = [
      { ...base, id: "linked", type: "gameSystem", value: "Linked", parentId: "company-a" },
      { ...base, id: "unassigned", type: "gameSystem", value: "Unassigned" },
      { ...base, id: "other", type: "gameSystem", value: "Other", parentId: "company-b" },
    ];

    expect(catalogOptionsForParent(items, "gameSystem", "company-a").map((item) => item.id)).toEqual(["linked", "unassigned"]);
  });
});

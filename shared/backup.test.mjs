// @vitest-environment node
import { describe, expect, it } from "vitest";

import { emptyData, parseBackup, parseData, migrateCatalogData } from "./data-schema.mjs";


const stamp = "2026-09-26T12:00:00.000Z";
const baseRecord = (id) => ({ id, createdAt: stamp, updatedAt: stamp });
const entry = (id = "model-1") => ({ ...baseRecord(id), name: "Test miniature", category: "miniature", ownership: "owned", quantity: 1, hobbyStatus: "primed" });
const company = { ...baseRecord("company-1"), name: "Test paints", source: "user" };
const paint = { ...baseRecord("paint-1"), companyId: company.id, name: "Red", stock: "reference", quantity: 0 };
const recipe = { ...baseRecord("recipe-1"), name: "Red armour", steps: [{ id: "step-1", area: "Armour", technique: "Basecoat", paintId: paint.id }], modelIds: ["model-1"], factions: [], factionIds: [] };

describe("stable catalog identities", () => {
  const item = (id, type, value, parentId) => ({ ...baseRecord(id), type, value, source: "user", ...(parentId ? { parentId } : {}) });
  const catalog = [item("publisher", "manufacturer", "Publisher"), item("maker", "manufacturer", "Third-party maker"),
    item("game-a", "gameSystem", "Game A", "publisher"), item("game-b", "gameSystem", "Game B"),
    item("faction-a", "faction", "Guard", "game-a"), item("faction-b", "faction", "Guard", "game-b"), item("resin", "material", "Resin")];
  const original = { ...entry(), manufacturer: "Third-party maker", gameSystem: "Game A", faction: "Guard", material: "Resin" };
  const data = () => ({ ...emptyData(), customCatalog: catalog, entries: [original] });

  it("migrates text by type and system, preserving unknown and ambiguous values", () => {
    const migrated = migrateCatalogData({ ...data(), entries: [original, { ...entry("unknown"), gameSystem: "Custom game", faction: "New faction" }],
      paintRecipes: [{ ...recipe, factionIds: undefined, factions: ["Guard", "New faction"] }], paintCompanies: [company], paints: [paint] });
    expect(migrated.entries[0]).toMatchObject({ manufacturerId: "maker", gameSystemId: "game-a", factionId: "faction-a", materialId: "resin" });
    expect(migrated.customCatalog.find((value) => value.id === "game-a").parentId).toBe("publisher");
    const custom = migrated.entries[1];
    expect(custom.gameSystem).toBe("Custom game");
    expect(migrated.customCatalog.find((value) => value.id === custom.gameSystemId)).not.toHaveProperty("parentId");
    expect(migrated.customCatalog.find((value) => value.id === custom.factionId).parentId).toBe(custom.gameSystemId);
    expect(migrated.paintRecipes[0]).toMatchObject({ factions: ["Guard"], factionIds: [custom.factionId] });
    expect(migrateCatalogData(migrated)).toEqual(migrated);
  });

  it("keeps duplicate legacy labels unlinked rather than selecting an arbitrary ID", () => {
    const migrated = migrateCatalogData({ ...data(), customCatalog: [...catalog, item("duplicate", "gameSystem", "Game A")] });
    expect(migrated.entries[0].gameSystem).toBe("Game A");
    expect(migrated.entries[0]).not.toHaveProperty("gameSystemId");
    expect(migrated.entries[0].faction).toBe("Guard");
    expect(migrated.entries[0]).not.toHaveProperty("factionId");
  });

  it("round-trips v3 identity links and migrates v2 recipe labels without losing sessions", () => {
    const linked = migrateCatalogData({ ...data(), paintCompanies: [company], paints: [paint], paintRecipes: [{ ...recipe, factionIds: undefined, factions: ["Guard"] }] });
    const backup = { ...linked, format: "quartermaster-backup", version: 3, exportedAt: stamp };
    expect(parseBackup(JSON.parse(JSON.stringify(backup)))).toEqual(backup);
    expect(() => parseBackup({ ...backup, paintRecipes: [{ ...backup.paintRecipes[0], factionIds: undefined }] })).toThrow();
    const older = { ...data(), format: "quartermaster-backup", version: 2, exportedAt: stamp, paintingSessions: [{ ...baseRecord("history"), title: "Bench time", date: "2026-09-26", modelIds: [original.id] }] };
    const upgraded = parseBackup(older);
    expect(upgraded.version).toBe(3);
    expect(upgraded.entries[0].factionId).toBe("faction-a");
    expect(upgraded.paintingSessions).toEqual(older.paintingSessions);
  });

});

describe("portable backup validation", () => {
  it("round-trips empty catalogs and painting links without seeding defaults", () => {
    const backup = { format: "quartermaster-backup", version: 3, exportedAt: stamp, ...emptyData(), entries: [entry()], paintCompanies: [company], paints: [paint], paintRecipes: [recipe] };
    expect(parseBackup(JSON.parse(JSON.stringify(backup)))).toEqual(backup);
  });

  it("supports original backups without painting arrays and strips removed receipt fields", () => {
    const backup = parseBackup({ format: "quartermaster-backup", version: 1, exportedAt: stamp,
      entries: [{ ...entry(), receiptUrl: "removed", legacy: { sheet: "Collection", row: 2, receipt: "removed" } }],
      customCatalog: [{ id: "old", type: "material", value: "Resin" }] });
    expect(backup.paints).toEqual([]);
    expect(backup.paintingSessions).toEqual([]);
    expect(backup.version).toBe(3);
    expect(backup.entries[0]).not.toHaveProperty("receiptUrl");
    expect(backup.entries[0].legacy).not.toHaveProperty("receipt");
    expect(backup.customCatalog[0]).toMatchObject({ createdAt: stamp, updatedAt: stamp, source: "user" });
    expect(() => parseBackup({ ...backup, version: 99 })).toThrow();
  });

  it("rejects malformed fields instead of silently dropping records", () => {
    expect(() => parseData({ ...emptyData(), entries: [{ id: "incomplete" }] })).toThrow();
    expect(() => parseData({ ...emptyData(), entries: [{ ...entry(), quantity: 1.5 }] })).toThrow();
    expect(() => parseData({ ...emptyData(), entries: [{ ...entry(), name: " " }] })).toThrow();
  });

  it("requires sessions in v2 and refuses to discard mislabeled v1 history", () => {
    const backup = { format: "quartermaster-backup", version: 2, exportedAt: stamp, ...emptyData() };
    const { paintingSessions: _sessions, ...incomplete } = backup;
    expect(() => parseBackup(incomplete)).toThrow();
    const { paints: _paints, ...missingPaints } = backup;
    expect(() => parseBackup(missingPaints)).toThrow();
    expect(() => parseBackup({ ...backup, version: 1, paintingSessions: [{ id: "would-be-lost" }] })).toThrow();
  });
});

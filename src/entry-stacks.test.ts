import { describe, expect, it } from "vitest";
import { entryStackKey, stackEntries } from "./entry-stacks";
import type { CollectionEntry } from "./types";
import { emptyData, migrateCatalogData, parseBackup } from "../shared/data-schema.mjs";
import { formatQuantity, quantityForStats } from "./quantity";

const stamp = "2026-09-27T12:00:00.000Z";
const model: CollectionEntry = { id: "one", name: "Trooper", category: "miniature", ownership: "owned", hobbyStatus: "primed", quantity: 2,
  paid: 3.1255, unitScore: 2, acquiredAt: "2025-01-01", createdAt: stamp, updatedAt: stamp };

describe("display-only collection stacks", () => {
  it("preserves boxed set labels through backups and keeps different origins in separate stacks", () => {
    const entries = [model, { ...model, id: "two", boxedSet: "Leviathan" }, { ...model, id: "three", boxedSet: "Starter set" }, { ...model, id: "four", boxedSet: "Leviathan" }];
    const restored = parseBackup({ format: "quartermaster-backup", version: 3, exportedAt: stamp, ...emptyData(), entries });
    expect(restored.entries).toEqual(entries);
    expect(stackEntries(restored.entries).map((stack) => stack.entries.length)).toEqual([1, 2, 1]);
  });
  it("counts unknown quantities as zero but retains ? through display, stacking and backups", () => {
    const unknown: CollectionEntry = { ...model, quantity: "?" };
    const entries = [unknown, { ...unknown, id: "two" }, { ...model, id: "zero", quantity: 0 }];
    const stacks = stackEntries(entries);
    expect(stacks).toHaveLength(2);
    expect(stacks[0]).toMatchObject({ quantity: 0, entry: { quantity: "?" } });
    expect(stacks[0].entries).toHaveLength(2);
    expect(quantityForStats("?")).toBe(0);
    expect(quantityForStats(7)).toBe(7);
    expect(formatQuantity("?")).toBe("?");
    expect(formatQuantity(0)).toBe("0");
    const restored = parseBackup({ format: "quartermaster-backup", version: 3, exportedAt: stamp, ...emptyData(), entries });
    expect(restored.entries.map((entry) => entry.quantity)).toEqual(["?", "?", 0]);
  });

  it("preserves original records, dates, totals and first appearance order", () => {
    const second = { ...model, id: "two", acquiredAt: "2026-01-01", paintedAt: "2026-02-01", legacy: { sheet: "Collection", row: 3 } };
    const other = { ...model, id: "three", name: "Captain" };
    const input = [model, other, second];
    const before = structuredClone(input);
    const stacks = stackEntries(input);
    expect(stacks.map((stack) => stack.id)).toEqual(["one", "three"]);
    expect(stacks[0]).toMatchObject({ quantity: 4, paid: 6.251, acquired: "Various", painted: "Various", latestAcquired: "2026-01-01" });
    expect(stacks[0].entries).toEqual([model, second]);
    expect(stacks[0].entries[1]).toBe(second);
    expect(input).toEqual(before);
    expect(stackEntries(input, false)).toHaveLength(3);
  });

  it.each(Object.entries({ name: "Captain", category: "terrain", ownership: "sold", quantity: 3, unitScore: 3, manufacturer: "Maker", manufacturerId: "maker",
    gameSystem: "Game", gameSystemId: "game", faction: "Guard", factionId: "faction", material: "Resin", materialId: "material", itemType: "Book", loadout: "Sword",
    hobbyStatus: "painted", msrp: 50, paid: 17, notes: "Different", storage: "Shelf", seller: "Shop" }))("keeps differing %s values separate", (field, value) => {
    expect(stackEntries([model, { ...model, id: "two", [field]: value }])).toHaveLength(2);
  });

  it("ignores dates and provenance but not original source status distinctions", () => {
    expect(entryStackKey({ ...model, legacy: { sheet: "Collection", row: 2 }, updatedAt: "2026-09-28T12:00:00.000Z" })).toBe(entryStackKey(model));
    const unknown = { ...model, hobbyStatus: "unknown" as const, legacy: { sheet: "Collection", row: 2, status: "Custom" } };
    expect(stackEntries([unknown, { ...unknown, id: "two", legacy: { ...unknown.legacy, status: "Other" } }])).toHaveLength(2);
    const painted = { ...model, hobbyStatus: "painted" as const, legacy: { sheet: "Collection", row: 2, status: "Painted" } };
    expect(stackEntries([painted, { ...painted, id: "two", legacy: { ...painted.legacy, status: "Commission Painted" } }])).toHaveLength(2);
  });

  it("distinguishes absent values from zero and handles identical/absent dates", () => {
    expect(stackEntries([model, { ...model, id: "two" }])[0].acquired).toBe("2025-01-01");
    expect(stackEntries([model])[0].painted).toBe("—");
    const zero = { ...model, quantity: 0, paid: 0 };
    expect(stackEntries([zero, { ...zero, id: "two" }])[0]).toMatchObject({ quantity: 0, paid: 0 });
    expect(stackEntries([zero, { ...zero, id: "two", paid: undefined }])).toHaveLength(2);
  });

  it("round-trips duplicate records, fractional allocations and extra fields through backup validation", () => {
    const entries = [model, { ...model, id: "two" }].map((entry) => ({ ...entry, itemType: "Infantry", loadout: "Spear" }));
    const data = migrateCatalogData({ ...emptyData(), entries });
    const restored = parseBackup({ format: "quartermaster-backup", version: 3, exportedAt: stamp, ...data });
    expect(restored.entries).toEqual(entries);
    expect(stackEntries(restored.entries)).toHaveLength(1);
  });
});

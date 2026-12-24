import { describe, expect, it } from "vitest";
import { createDefaultPaintCompanies, missingPaintCount, modelsForFaction, recipePaintIds } from "./painting";
import type { CollectionEntry, Paint, PaintRecipe } from "./types";

const now = "2026-09-23T12:00:00.000Z";

function paint(id: string, stock: Paint["stock"]): Paint {
  return { id, companyId: "company", name: id, stock, quantity: stock === "owned" ? 1 : 0, createdAt: now, updatedAt: now };
}

function recipe(paintIds: string[]): PaintRecipe {
  return {
    id: "recipe",
    name: "Test scheme",
    factions: [],
    modelIds: [],
    steps: paintIds.map((paintId, index) => ({ id: String(index), area: "Armour", technique: "Layer", paintId })),
    createdAt: now,
    updatedAt: now,
  };
}

function entry(id: string, faction?: string): CollectionEntry {
  return { id, name: id, category: "miniature", ownership: "owned", quantity: 1, hobbyStatus: "unassembled", faction, createdAt: now, updatedAt: now };
}

describe("painting helpers", () => {
  it("seeds a practical set of paint companies", () => {
    const names = createDefaultPaintCompanies(now).map((company) => company.name);
    expect(names).toContain("Citadel");
    expect(names).toContain("Vallejo");
    expect(new Set(names).size).toBe(names.length);
  });

  it("deduplicates paints and counts anything not owned as needed", () => {
    const scheme = recipe(["red", "red", "blue", "missing"]);
    expect(recipePaintIds(scheme)).toEqual(["red", "blue", "missing"]);
    expect(missingPaintCount(scheme, [paint("red", "owned"), paint("blue", "wanted")])).toBe(2);
  });

  it("matches faction IDs rather than similarly named factions in other games", () => {
    const entries = [{ ...entry("one", "Guard"), factionId: "game-a-guard" }, { ...entry("two", "Guard"), factionId: "game-b-guard" }, entry("three", "Guard")];
    expect(modelsForFaction(entries, "game-a-guard").map((item) => item.id)).toEqual(["one"]);
  });
});

// @vitest-environment node
import { readFile } from "node:fs/promises";
import path from "node:path";
import readExcelFile from "read-excel-file/universal";
import { importHeaders, importTemplate, workbook } from "./importTemplate";
import { describe, expect, it } from "vitest";
import { reviewImport, entryFingerprint } from "./importer";
import { mapLegacyStatus, parseCanonicalRows, parseCsvRows, parseWorkbook } from "./spreadsheet";
import { emptyData, migrateCatalogData } from "../shared/data-schema.mjs";

describe("legacy status mapping", () => {
  it("separates sold ownership from painted progress", () => {
    expect(mapLegacyStatus("Sold - Painted", "owned")).toEqual({ ownership: "sold", hobbyStatus: "painted" });
  });

  it("maps preorders without inventing hobby progress", () => {
    expect(mapLegacyStatus("Preordered", "owned")).toEqual({ ownership: "preordered", hobbyStatus: "unknown" });
  });

  it("retains wishlist ownership", () => {
    expect(mapLegacyStatus(null, "wishlist")).toEqual({ ownership: "wishlist", hobbyStatus: "unknown" });
  });
});

describe("workbook migration", () => {
  it("ignores catalog identity metadata when matching a text import against migrated records", () => {
    const stamp = "2026-09-26T12:00:00.000Z";
    const entry = { id: "model", name: "Test", category: "miniature" as const, ownership: "owned" as const, hobbyStatus: "primed" as const, quantity: 1,
      manufacturer: "Maker", gameSystem: "Game", faction: "Guard", material: "Resin", createdAt: stamp, updatedAt: stamp };
    expect(entryFingerprint({ ...entry, manufacturerId: "m", gameSystemId: "g", factionId: "f", materialId: "r" })).toBe(entryFingerprint(entry));
    expect(reviewImport([entry], [{ ...entry, factionId: "f" }]).duplicateIds).toEqual([entry.id]);
  });
  type Expectations = { bySheet: Record<string, number>; warning?: string; examples: object[] };
  async function checkRecords(input: ArrayBuffer, file: string, expected: Expectations) {
    const { entries, summary } = await parseWorkbook(input, file);
    expect(summary.bySheet).toEqual(expected.bySheet);
    const total = Object.values(summary.bySheet).reduce((sum, count) => sum + count, 0);
    expect(entries).toHaveLength(total);
    expect(reviewImport(entries, []).errors).toEqual([]);
    const migrated = migrateCatalogData({ ...emptyData(), entries });
    const fields = (entry: typeof entries[number]) => [entry.id, entry.name, entry.quantity, entry.notes, entry.legacy];
    expect(migrated.entries.map(fields)).toEqual(entries.map(fields));
    expect(migrateCatalogData(migrated)).toEqual(migrated);
    if (expected.warning) expect(summary.warnings).toContain(expected.warning);
    expect(entries.slice(0, expected.examples.length)).toMatchObject(expected.examples);
  }

  it("retains all six inventory sheets, including unnamed terrain", async () => {
    const input = workbook({
      Collection: [["Name", "#", "Acquired", "Paid", "Notes"], ["Scout", 2, "2024-02-29", 7, "A & B"], ["Captain", 1, "", 3.1255]],
      Terrain: [["Name", "#"], ["", 3], ["", "?"]],
      "Accessories and Books": [["Name"], ["Book"]],
      "Board Games": [["Name"], ["Puzzle"]],
      Supplies: [["Name", "#"], ["Brush", 1]],
      Wishlist: [["Name", "#"], ["Tank", 1]],
    });
    await checkRecords(input, "inventory.xlsx", {
      bySheet: { Collection: 2, Terrain: 2, "Accessories and Books": 1, "Board Games": 1, Supplies: 1, Wishlist: 1 },
      warning: "2 populated Terrain rows had no name and received a review label.",
      examples: [{ name: "Scout", acquiredAt: "2024-02-29", paid: 7, notes: "A & B" }, { name: "Captain", paid: 3.1255 }],
    });
  });

  const file = process.env.QM_TEST_WORKBOOK;
  if (file) it("checks the explicitly selected private workbook", async () => {
    const expected = JSON.parse(await readFile(`${file}.expected.json`, "utf8"));
    const bytes = await readFile(file);
    await checkRecords(new Uint8Array(bytes).buffer, path.basename(file), expected);
  }, 15_000);

  it("downloads identical, header-only XLSX and CSV templates", async () => {
    const sheets = await readExcelFile(await importTemplate("xlsx").arrayBuffer());
    expect(sheets).toEqual([{ sheet: "Import", data: [importHeaders] }]);
    expect((await importTemplate("csv").text()).trim()).toBe(importHeaders.join(","));
  });

  it("imports records under the template headers in both formats", async () => {
    const rows = [
      ["Scout", "miniature", "owned", 20, 20],
      ["Gate", "terrain", "owned", 2, 8],
      ["Team", "miniature", "wishlist", 5, 5],
    ];
    const input = workbook({ Import: [importHeaders, ...rows] });
    const xlsx = await parseWorkbook(input, "inventory.xlsx");
    const csv = await importTemplate("csv").text() + rows.map(row => row.join(",")).join("\r\n");
    const parsed = parseCanonicalRows(parseCsvRows(csv), "inventory.csv", "CSV");
    expect(xlsx.summary.bySheet).toEqual({ Import: 3 });
    expect(parsed.summary.bySheet).toEqual({ CSV: 3 });
    for (const { entries } of [xlsx, parsed]) {
      expect(entries).toHaveLength(3);
      expect(entries[0]).toMatchObject({ name: "Scout", category: "miniature", quantity: 20, unitScore: 20 });
      expect(entries[0]).not.toHaveProperty("receiptUrl");
      expect(entries[2]).toMatchObject({ ownership: "wishlist", hobbyStatus: "unknown" });
    }
  });

  it("handles commas and escaped quotes in CSV cells", () => {
    const rows = parseCsvRows('Name,Notes\r\n"Captain, Veteran","Said ""ready"""\r\n');
    expect(rows[1]).toEqual(["Captain, Veteran", 'Said "ready"']);
  });

  it("previews row errors and detects exact duplicates across files and within a file", () => {
    const { entries } = parseCanonicalRows([
      ["Name", "Quantity"], ["Trooper", 1], ["Trooper", 1], ["Broken", -1],
    ], "first.csv", "CSV");
    const first = reviewImport(entries, []);
    expect(first.entries).toHaveLength(2);
    expect(first.duplicateIds).toEqual([]);
    expect(first.sourceDuplicateIds).toEqual([entries[1].id]);
    expect(first.errors[0]).toContain("row 4");
    const again = parseCanonicalRows([["Name", "Quantity"], ["Trooper", 1]], "renamed.csv", "CSV");
    expect(reviewImport(again.entries, [entries[0]]).duplicateIds).toEqual([again.entries[0].id]);
  });

  it("preserves repeated source rows and consumes existing matches one-for-one", () => {
    const { entries } = parseCanonicalRows([["Name", "Quantity"], ["Trooper", 1], ["Trooper", 1], ["Trooper", 1]], "repeat.csv", "CSV");
    const first = reviewImport(entries, []);
    expect(first.entries).toHaveLength(3);
    expect(first.duplicateIds).toHaveLength(0);
    const partial = reviewImport(entries, [entries[0]]);
    expect(partial.duplicateIds).toHaveLength(1);
    expect(partial.entries.filter((entry) => !partial.duplicateIds.includes(entry.id))).toHaveLength(2);
    expect(reviewImport(entries, entries).duplicateIds).toHaveLength(3);
  });

  it("retains types, loadouts, high precision allocations and blank optional numbers", () => {
    const { entries } = parseCanonicalRows([["Name", "Quantity", "US", "MSRP", "Paid", "Type", "Loadout"], ["Book", "", "", "", "3.1255", "Rulebook", "First edition"]], "fields.csv", "CSV");
    expect(entries[0]).toMatchObject({ quantity: "?", paid: 3.1255, itemType: "Rulebook", loadout: "First edition" });
    expect(entries[0].msrp).toBeUndefined();
    expect(entries[0].unitScore).toBeUndefined();
  });

  it("reports unsupported supplied dates instead of silently erasing them", () => {
    const { entries } = parseCanonicalRows([["Name", "Acquired"], ["Trooper", "sometime last year"]], "dates.csv", "CSV");
    expect(reviewImport(entries, []).errors).toHaveLength(1);
  });

  it("preserves unknown quantities without confusing them with known zeros", () => {
    const { entries, summary } = parseCanonicalRows([["Name", "Quantity"], ["Unknown", "?"], ["Missing", ""], ["Zero", 0], ["Dash", "-"], ["Known", "10"]], "quantities.csv", "CSV");
    expect(entries.map((entry) => entry.quantity)).toEqual(["?", "?", 0, "?", 10]);
    expect(reviewImport(entries, []).errors).toEqual([]);
    expect(summary.warnings).toContain("CSV: 3 rows have unknown quantities (?). They remain separate records and count as 0 in model statistics.");
    expect(parseCanonicalRows([["Name"], ["Book"]], "no-quantity.csv", "CSV").entries[0].quantity).toBe(1);
    const invalid = parseCanonicalRows([["Name", "Quantity"], ["Mistake", "abc"]], "invalid.csv", "CSV");
    expect(reviewImport(invalid.entries, []).errors[0]).toContain("row 2");
  });
});

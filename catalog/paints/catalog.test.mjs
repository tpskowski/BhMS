// @vitest-environment node
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { validateBatch, validateCatalog } from "./validate.mjs";

const read = (name) => JSON.parse(readFileSync(new URL(name, import.meta.url), "utf8"));
const sources = read("./sources.json").sources;
const model = () => read("./staging/vallejo-model-color-cc329-r00.json");
const game = () => read("./staging/vallejo-game-color-cc266-2025.json");

describe("paint research staging", () => {
  it("validates all source links, reviewed file digests and totals", () => {
    expect(validateCatalog()).toEqual({ ranges: 8, paints: 1277, auxiliaries: 23, unresolved: 2 });
    expect(sources).toHaveLength(8);
  });

  it("preserves printed codes rather than display indexes", () => {
    expect(model().paints[0]).toMatchObject({ name: "White", productCode: "70.951" });
    expect(model().paints.at(-1)).toMatchObject({ name: "Gunmetal Blue", productCode: "70.800" });
    expect(model().paints.some((p) => p.productCode === "70.790")).toBe(false); // Liquid Metal
    expect(game().paints.some((p) => p.productCode === "72.401")).toBe(false); // Xpress
  });

  it("keeps identical Game Color names with different types/codes distinct", () => {
    const blacks = game().paints.filter((p) => p.name === "Black");
    expect(blacks.map((p) => p.productCode).sort()).toEqual(["72.051", "72.094", "73.201"]);
    expect(() => validateBatch(game(), sources)).not.toThrow();
  });

  it("preserves the source's duplicated position 51 without merging paints", () => {
    const duplicatedPosition = game().paints.filter((p) => p.source.locator.startsWith("chart-position:51;"));
    expect(duplicatedPosition.map((p) => p.productCode).sort()).toEqual(["72.029", "72.030"]);
    expect(new Set(duplicatedPosition.map((p) => p.id)).size).toBe(2);
  });

  it("does not invent Fanatic codes, colors, ownership or availability", () => {
    const data = read("./staging/army-painter-fanatic-poster.json");
    expect(data.paints.every((p) => p.productCode === null && p.colorHex === null && p.availability === "unknown" && !("stock" in p))).toBe(true);
    expect(data.excludedAuxiliaries.map((p) => p.name)).toContain("Wash Medium");
  });

  it("rejects duplicate IDs and duplicate product codes even under a new ID", () => {
    const data = model();
    data.paints.push(structuredClone(data.paints[0]));
    expect(() => validateBatch(data, sources)).toThrow(/Duplicate/);
    data.paints.at(-1).id += "-duplicate";
    data.paints.at(-1).source.locator += "-duplicate";
    expect(() => validateBatch(data, sources)).toThrow(/Duplicate product code/);
  });

  it("preserves PRO Acryl printed codes and removes overlapping headings", () => {
    const data = read("./staging/monument-pro-acryl-list.json");
    expect(data.paints.find((p) => p.productCode === "001")).toMatchObject({ name: "Bold Titanium White" });
    expect(data.paints.find((p) => p.productCode === "S01")).toMatchObject({ name: "Dark Jade", sourceSection: "Signature Series" });
    expect(data.paints.find((p) => p.productCode === "AMP-010")).toMatchObject({ name: "Steel", subtype: "Metallic" });
    expect(data.excludedAuxiliaries[0]).toMatchObject({ name: "Metallic Medium", productCode: "033" });
    expect(data.paints.every((p) => !/Expert|1-Step|Colors:|Series:/.test(p.name))).toBe(true);
  });

  it("keeps Citadel Dry and Layer paints with the same name distinct", () => {
    const data = read("./staging/gw-citadel-gift-guide-2025.json");
    const paints = data.paints.filter((p) => p.name === "Hoeth Blue");
    expect(paints.map((p) => p.subtype).sort()).toEqual(["Dry", "Layer"]);
    expect(new Set(paints.map((p) => p.id)).size).toBe(2);
    expect(data.excludedAuxiliaries.map((p) => p.name).sort()).toEqual(["Ardcoat", "Contrast Medium", "Lahmian Medium", "Stormshield"]);
  });

  it("retains visual transcription source pins and complete Air row coverage", () => {
    for (const name of ["citadel", "army-painter-air"]) {
      const fixture = read(`./transcriptions/${name}.json`);
      expect(fixture.sourceSha256).toBe(sources.find((s) => s.id === fixture.sourceId).sha256);
    }
    const air = read("./staging/army-painter-air-poster.json");
    expect(air.paints).toHaveLength(126);
    expect(air.excludedAuxiliaries).toHaveLength(8);
    expect(air.paints.filter((p) => p.subtype === "Metallic")).toHaveLength(18);
    expect(air.paints.filter((p) => p.subtype === "Fluorescent")).toHaveLength(6);
    expect(air.paints.every((p) => p.productCode === null)).toBe(true);
  });

  it("quarantines ambiguous Two Thin Coats labels and uses the visible Ares Flesh heading", () => {
    const data = read("./staging/two-thin-coats-180-v6.json");
    expect(data.unresolvedEntries.map((p) => p.name)).toEqual(["Overlord Brass", "Overlord Brass"]);
    expect(data.paints.some((p) => p.name === "Overlord Brass")).toBe(false);
    expect(data.paints.filter((p) => p.name === "Ares Flesh")).toHaveLength(1);
    expect(data.paints.filter((p) => p.name === "Bard Skin")).toHaveLength(1);
    expect(data.paints[0].sourceRole).toBe("Shadow");
    expect(data.paints.every((p) => p.productCode === null)).toBe(true);
  });

  it("rejects promotion of unresolved entries or omission of their explanation", () => {
    const promoted = read("./staging/two-thin-coats-180-v6.json");
    promoted.paints.push(promoted.unresolvedEntries.pop());
    expect(() => validateBatch(promoted, sources)).toThrow(/quarantined/);
    const unexplained = read("./staging/two-thin-coats-180-v6.json");
    delete unexplained.unresolvedEntries[0].reviewIssues;
    expect(() => validateBatch(unexplained, sources)).toThrow(/explanation/);
  });

  it("uses reproducible LF-only generated JSON on every platform", () => {
    for (const source of sources) {
      const bytes = readFileSync(new URL(`./staging/${source.id}.json`, import.meta.url));
      expect(bytes.includes(13)).toBe(false);
    }
  });

  it("rejects source mismatches, accidental ownership and auxiliary promotion", () => {
    const wrongSource = model();
    wrongSource.sourceSha256 = "0".repeat(64);
    expect(() => validateBatch(wrongSource, sources)).toThrow(/digest mismatch/);
    const owned = model();
    owned.paints[0].stock = "owned";
    expect(() => validateBatch(owned, sources)).toThrow();
    const auxiliary = model();
    auxiliary.paints[0].kind = "auxiliary";
    expect(() => validateBatch(auxiliary, sources)).toThrow(/Auxiliaries/);
  });
});

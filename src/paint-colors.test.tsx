import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import catalog from "./data/paint-colors.json";
import { findPaintColorReference, paintDisplayColor, paintColorReferences } from "./paint-colors";
import { PaintSwatch } from "./components/PaintSwatch";
import { PaintDrawer } from "./pages/PaintingPage";
import { saveRecord } from "./db";
import type { Paint, PaintCompany } from "./types";

vi.mock("./db", () => ({ db: {}, getDataRevision: () => 7, saveRecord: vi.fn().mockResolvedValue(undefined), deleteRecords: vi.fn() }));
afterEach(() => { cleanup(); vi.clearAllMocks(); });
const stamp = "2026-09-27T00:00:00.000Z";
const company: PaintCompany = { id: "maker", name: "Citadel", source: "user", createdAt: stamp, updatedAt: stamp };
const paint: Paint = { id: "red", name: "Mephiston Red", companyId: "maker", stock: "reference", quantity: 0, createdAt: stamp, updatedAt: stamp };

describe("PDF paint colour references", () => {
  it("covers the original 1,277 chart paints plus 90 Speedpaint entries, with source provenance", () => {
    expect(paintColorReferences).toHaveLength(1367);
    expect(new Set(paintColorReferences.map((p) => p.id)).size).toBe(1367);
    const sources = JSON.parse(readFileSync("catalog/paints/sources.json", "utf8")).sources;
    for (const source of sources) {
      const refs = paintColorReferences.filter((p) => p.sourceId === source.id);
      const staged = JSON.parse(readFileSync(`catalog/paints/staging/${source.id}.json`, "utf8"));
      expect(refs.map((p) => p.id)).toEqual(staged.paints.map((p: {id: string}) => p.id));
      expect(catalog.sources[source.id as keyof typeof catalog.sources].sha256).toBe(source.sha256);
      for (const ref of refs) {
        expect(ref.colorHex).toMatch(/^#[a-f0-9]{6}$/);
        expect(ref.approximate).toBe(true);
        expect(ref.page).toBeGreaterThan(0);
        expect(ref.sampleBbox).toHaveLength(4);
        expect(ref.sampleBbox[2]).toBeGreaterThan(ref.sampleBbox[0]);
        expect(ref.sampleBbox[3]).toBeGreaterThan(ref.sampleBbox[1]);
      }
    }
  });
  it("pins the visually reviewed generated colour data", () => {
    const review = JSON.parse(readFileSync("catalog/paints/color-review.json", "utf8"));
    expect(createHash("sha256").update(readFileSync("src/data/paint-colors.json")).digest("hex")).toBe(review.sha256);
  });
  it("uses company-scoped product codes or an unambiguous exact name", () => {
    expect(findPaintColorReference({ name: "Red", productCode: "70.926" }, "Vallejo")?.rangeId).toBe("model-color");
    expect(findPaintColorReference({ name: "mephiston red" }, "Citadel")?.colorHex).toBe("#990f13");
    expect(findPaintColorReference({ name: "Mephiston Red" }, "Reaper")).toBeUndefined();
    expect(findPaintColorReference({ name: "Mephiston Red", productCode: "UNKNOWN" }, "Citadel")).toBeUndefined();
    expect(findPaintColorReference({ name: "Mephiston Red" })).toBeUndefined();
  });
  it("never guesses across Army Painter ranges or repeated Citadel types", () => {
    expect(findPaintColorReference({ name: "Matt White" }, "Army Painter")).toBeUndefined();
    expect(findPaintColorReference({ name: "Matt White" }, "Army Painter Air")?.rangeId).toBe("warpaints-air");
    expect(findPaintColorReference({ name: "Dawnstone" }, "Citadel")).toBeUndefined();
    expect(findPaintColorReference({ name: "Dawnstone", paintType: "Layer" }, "Citadel")?.subtype).toBe("Layer");
    expect(findPaintColorReference({ name: "Overlord Brass" }, "Two Thin Coats")).toBeUndefined();
  });
  it("preserves custom colours and does not mutate paint records", () => {
    const original = { ...paint, colorHex: "#123456" };
    expect(paintDisplayColor(original, "Citadel").hex).toBe("#123456");
    expect(paintDisplayColor(original, "Citadel").reference).toBeUndefined();
    expect(original.colorHex).toBe("#123456");
    expect(paint.colorHex).toBeUndefined();
  });
  it("rejects text/marker contamination in representative light, dark and vivid swatches", () => {
    expect(findPaintColorReference({ name: "", productCode: "S35" }, "Pro Acryl")?.colorHex).toBe("#3b5fab");
    expect(findPaintColorReference({ name: "", productCode: "001" }, "Pro Acryl")?.colorHex).toBe("#ffffff");
    expect(findPaintColorReference({ name: "", productCode: "002" }, "Pro Acryl")?.colorHex).toBe("#242424");
    expect(findPaintColorReference({ name: "", productCode: "70.951" }, "Vallejo")?.colorHex).toBe("#ffffff");
  });
});

describe("paint swatches and editor", () => {
  it("renders an accessible approximate swatch and keeps unknown paints uncoloured", () => {
    const { rerender } = render(<PaintSwatch paint={paint} companyName="Citadel" />);
    expect(screen.getByRole("img")).toHaveStyle({ backgroundColor: "#990f13" });
    expect(screen.getByRole("img")).toHaveAccessibleName(/Approximate PDF colour/);
    rerender(<PaintSwatch paint={paint} companyName="Reaper" />);
    expect(screen.getByRole("img")).toHaveClass("paint-swatch-empty");
  });
  it("previews an automatic PDF colour without storing an invented custom colour", async () => {
    render(<PaintDrawer open paint={paint} companies={[company]} onClose={vi.fn()} />);
    expect(screen.getByLabelText("Paint colour hex value")).toHaveValue("");
    expect(screen.getByText("#990f13")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Save paint" }));
    expect(saveRecord).toHaveBeenCalledWith("paints", expect.objectContaining({ colorHex: undefined }), 7);
  });
  it("supports custom overrides and an explicit return to the PDF colour", () => {
    render(<PaintDrawer open paint={{ ...paint, colorHex: "#123456" }} companies={[company]} onClose={vi.fn()} />);
    expect(screen.getByLabelText("Paint colour hex value")).toHaveValue("#123456");
    fireEvent.click(screen.getByRole("button", { name: "Use PDF colour" }));
    expect(screen.getByLabelText("Paint colour hex value")).toHaveValue("");
    fireEvent.change(screen.getByLabelText("Paint name"), { target: { value: "Unknown paint" } });
    expect(screen.getByText(/No unambiguous PDF match/)).toBeInTheDocument();
  });
});

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import speedpaint from "./data/speedpaint-colors.json";
import { findPaintColorReference, paintDisplayColor } from "./paint-colors";
import { PaintSwatch } from "./components/PaintSwatch";
import { PaintChartsBrowser } from "./components/PaintChartsBrowser";
import type { Paint } from "./types";

afterEach(cleanup);
const paint: Paint = { id: "red", name: "Blood Red", companyId: "army-painter", paintType: "Contrast / speedpaint", stock: "reference", quantity: 0, createdAt: "2026-10-08T00:00:00.000Z", updatedAt: "2026-10-08T00:00:00.000Z" };

describe("Speedpaint cube colours", () => {
  it("pins the reviewed PDF and all 270 face samples without inventing absent names or codes", () => {
    const review = JSON.parse(readFileSync("catalog/paints/speedpaint-color-review.json", "utf8"));
    const hash = (path: string) => createHash("sha256").update(readFileSync(path)).digest("hex");
    expect(hash("src/data/speedpaint-colors.json")).toBe(review.sha256);
    expect(speedpaint.sources["army-painter-speedpaint-practical"].sha256).toBe(review.sourceSha256);
    expect(speedpaint.paints).toHaveLength(90);
    expect(speedpaint.paints.filter((entry) => entry.secondaryName)).toHaveLength(79);
    for (const entry of speedpaint.paints) {
      expect(entry.productCode).toBeNull();
      expect(Object.keys(entry.colorFaces)).toEqual(["top", "left", "right"]);
      for (const [face, hex] of Object.entries(entry.colorFaces)) {
        expect(hex).toMatch(/^#[a-f0-9]{6}$/);
        const box = entry.faceSampleBboxes[face as keyof typeof entry.colorFaces];
        expect(box[0]).toBeGreaterThan(entry.cubeBbox[0]);
        expect(box[1]).toBeGreaterThan(entry.cubeBbox[1]);
        expect(box[2]).toBeLessThan(entry.cubeBbox[2]);
        expect(box[3]).toBeLessThan(entry.cubeBbox[3]);
      }
    }
    expect(speedpaint.paints.find((entry) => entry.name === "Hive Dweller Purple")?.secondaryName).toBe("Very Dark Purple");
    expect(speedpaint.paints.find((entry) => entry.name === "Hoplite Gold")?.secondaryName).toBeNull();
  });

  it("matches official and secondary names within the range and preserves custom overrides", () => {
    const reference = findPaintColorReference(paint, "Army Painter Speedpaint 2.0");
    expect(reference?.name).toBe("Blood Red");
    expect(reference?.secondaryName).toBe("Strong Red");
    expect(findPaintColorReference({ name: "Strong Red" }, "Speedpaint 2.0")).toEqual(reference);
    expect(findPaintColorReference({ name: "Strong Red", productCode: "UNKNOWN" }, "Speedpaint")).toBeUndefined();
    expect(findPaintColorReference({ name: "Strong Red" }, "Reaper")).toBeUndefined();
    const { rerender } = render(<PaintSwatch paint={paint} companyName="Army Painter" />);
    const dot = screen.getByRole("img");
    expect(dot.style.backgroundImage).toContain("conic-gradient");
    expect(dot).toHaveAccessibleName(/top .*left .*right/);
    expect(paintDisplayColor(paint, "Army Painter").faces).toEqual(reference?.colorFaces);
    rerender(<PaintSwatch paint={{ ...paint, colorHex: "#123456" }} companyName="Army Painter" />);
    expect(screen.getByRole("img").style.backgroundImage).toBe("");
    expect(screen.getByRole("img")).toHaveStyle({ backgroundColor: "#123456" });
  });

  it("shows official names above searchable secondary names with segmented chart dots", () => {
    render(<PaintChartsBrowser />);
    fireEvent.change(screen.getByLabelText("Choose paint chart"), { target: { value: "speedpaint-2" } });
    expect(screen.getByRole("status")).toHaveTextContent("90 paints shown");
    fireEvent.change(screen.getByLabelText("Search paint charts"), { target: { value: "Strong Red" } });
    expect(screen.getByText("Blood Red")).toBeInTheDocument();
    expect(screen.getByText("Strong Red")).toBeInTheDocument();
    expect(screen.getByText("Blood Red").tagName).toBe("STRONG");
    for (const dot of screen.getAllByRole("img")) expect(dot).toHaveClass("chart-colour-faces");
    expect(screen.getByRole("link", { name: /Source PDF/ })).toHaveAttribute("href", "https://cdn.shopify.com/s/files/1/0781/9850/5747/files/A3_Speedpaint_Practical_Naming_Chart.pdf?v=1719908068#page=1");
  });
});

import { paintColorReferences, paintColorSource } from "./paint-colors";

const definitions = [
  { id: "speedpaint-2", brand: "The Army Painter", name: "Speedpaint 2.0", coverage: "89 paints and Speedpaint Medium from the Practical Naming Chart. Cube labels are the official names; adjacent descriptions are secondary names. Three approximate colours are sampled from the top, left and right cube faces. Metallics and medium have no secondary name in the PDF. Product codes are not supplied." },
  { id: "pro-acryl", brand: "Monument Hobbies", name: "PRO Acryl", coverage: "144 paints from the paint list. Primers, basing products, pigments, 1-Step and Expert Artist paints are outside this chart." },
  { id: "citadel-colour", brand: "Citadel / Games Workshop", name: "Citadel Colour", coverage: "Base, Layer, Shade, Contrast, Dry and Technical from the 2025 gift guide. Air, sprays and auxiliaries are not included." },
  { id: "game-color", brand: "Vallejo", name: "Game Color", coverage: "129 paints from CC266. Xpress Color, auxiliaries and equivalence tables are outside this chart." },
  { id: "model-color", brand: "Vallejo", name: "Model Color", coverage: "204 paints from CC329 R00. Liquid Metal and auxiliaries are outside this chart." },
  { id: "metal-color", brand: "Vallejo", name: "Metal Color", coverage: "17 metallic paints from page 44 of the 2026 catalog. Swatches cannot reproduce metallic reflections." },
  { id: "two-thin-coats", brand: "Two Thin Coats", name: "Two Thin Coats", coverage: "176 paints from the 180-paint v6 chart. Two conflicting Overlord Brass entries and auxiliaries are omitted; Dark Arts and later additions are not covered." },
  { id: "warpaints-fanatic", brand: "The Army Painter", name: "Warpaints Fanatic", coverage: "210 paints from the all-colours poster. Speedpaint and original Warpaints belong to other ranges." },
  { id: "warpaints-air", brand: "The Army Painter", name: "Warpaints Air", coverage: "126 paints from the all-colours poster. Speedpaint and other Army Painter ranges are not included." },
];

export const paintCharts = definitions.map((chart) => {
  const paints = paintColorReferences.filter((paint) => paint.rangeId === chart.id);
  return { ...chart, paints, source: paintColorSource(paints[0]), pages: [...new Set(paints.map((paint) => paint.page))].sort((a, b) => a - b) };
});

export const paintChartCount = paintCharts.reduce((count, chart) => count + chart.paints.length, 0);

export function filterPaintChart(chart: (typeof paintCharts)[number], query: string, type: string, sort: string) {
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const paints = chart.paints.filter((paint) => {
    const text = [chart.brand, chart.name, paint.name, paint.secondaryName, paint.productCode, paint.subtype, paint.colorHex, ...Object.values(paint.colorFaces ?? {})].join(" ").toLowerCase();
    return (type === "all" || type === paint.subtype) && terms.every((term) => text.includes(term));
  });
  if (sort === "name") paints.sort((a, b) => a.name.localeCompare(b.name));
  if (sort === "code") paints.sort((a, b) => (a.productCode || "\uffff").localeCompare(b.productCode || "\uffff", undefined, { numeric: true }) || a.name.localeCompare(b.name));
  return paints;
}

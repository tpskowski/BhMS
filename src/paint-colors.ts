import catalog from "./data/paint-colors.json";
import speedpaintCatalog from "./data/speedpaint-colors.json";
import type { Paint } from "./types";

export interface PaintColorFaces { top: string; left: string; right: string }
export type PaintColorReference = (typeof catalog.paints)[number] & { secondaryName?: string | null; colorFaces?: PaintColorFaces };
export const paintColorReferences: PaintColorReference[] = [...catalog.paints, ...speedpaintCatalog.paints];
const sources = { ...catalog.sources, ...speedpaintCatalog.sources };
type PaintIdentity = Pick<Paint, "name" | "productCode" | "paintType">;
const normalize = (value = "") => value.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");
const companies: Record<string, string[]> = {
  vallejo: ["Vallejo", "Acrylicos Vallejo"],
  "army-painter": ["Army Painter", "The Army Painter"],
  "games-workshop": ["Games Workshop", "GW", "Citadel", "Citadel Colour", "Citadel Color", "Warhammer Colour", "Citadel / GW"],
  "monument-hobbies": ["Monument Hobbies", "Pro Acryl", "Monument Hobbies / Pro Acryl"],
  "two-thin-coats": ["Two Thin Coats", "Duncan Rhodes", "Duncan Rhodes Two Thin Coats"],
};
const ranges: Record<string, string[]> = {
  "model-color": ["Vallejo Model Color", "Vallejo Model Colour"],
  "game-color": ["Vallejo Game Color", "Vallejo Game Colour"],
  "metal-color": ["Vallejo Metal Color", "Vallejo Metal Colour"],
  "warpaints-fanatic": ["Army Painter Fanatic", "Army Painter Warpaints Fanatic", "The Army Painter Warpaints Fanatic", "Warpaints Fanatic"],
  "warpaints-air": ["Army Painter Air", "Army Painter Warpaints Air", "The Army Painter Warpaints Air", "Warpaints Air"],
  "speedpaint-2": ["Speedpaint", "Speedpaint 2.0", "Army Painter Speedpaint", "Army Painter Speedpaint 2.0", "The Army Painter Speedpaint", "The Army Painter Speedpaint 2.0"],
};

/** Conservative lookup: never infer a company from a paint name or guess between ranges. */
export function findPaintColorReference(paint: PaintIdentity, companyName = ""): PaintColorReference | undefined {
  const key = normalize(companyName);
  const rangeId = Object.entries(ranges).find(([, aliases]) => aliases.some((alias) => normalize(alias) === key))?.[0];
  const companyId = Object.entries(companies).find(([, aliases]) => aliases.some((alias) => normalize(alias) === key))?.[0];
  if (!rangeId && !companyId) return undefined;
  let candidates = paintColorReferences.filter((ref) => rangeId ? ref.rangeId === rangeId : ref.companyId === companyId);
  if (paint.productCode?.trim()) {
    // An unknown/conflicting explicit code must not silently fall back to a name.
    candidates = candidates.filter((ref) => ref.productCode && normalize(ref.productCode) === normalize(paint.productCode));
  } else {
    const official = candidates.filter((ref) => normalize(ref.name) === normalize(paint.name));
    candidates = official.length ? official : candidates.filter((ref) => ref.secondaryName && normalize(ref.secondaryName) === normalize(paint.name));
  }
  if (candidates.length > 1 && paint.paintType) {
    const type = normalize(paint.paintType === "Contrast / speedpaint" ? "Contrast" : paint.paintType);
    candidates = candidates.filter((ref) => normalize(ref.subtype === "Contrast / speedpaint" ? "Contrast" : ref.subtype) === type);
  }
  return candidates.length === 1 ? candidates[0] : undefined;
}

export function paintDisplayColor(paint: PaintIdentity & { colorHex?: string }, companyName = "") {
  if (paint.colorHex) return { hex: paint.colorHex, faces: undefined, label: `Custom colour ${paint.colorHex}`, reference: undefined };
  const reference = findPaintColorReference(paint, companyName);
  return reference
    ? { hex: reference.colorHex, faces: reference.colorFaces, label: reference.colorFaces
      ? `Approximate PDF colours · top ${reference.colorFaces.top}, left ${reference.colorFaces.left}, right ${reference.colorFaces.right} · ${reference.name}${reference.secondaryName ? ` · ${reference.secondaryName}` : ""}`
      : `Approximate PDF colour ${reference.colorHex} · ${reference.rangeId} · page ${reference.page}`, reference }
    : { hex: undefined, faces: undefined, label: "No colour set or unambiguous PDF match", reference: undefined };
}

export function paintSwatchStyle(hex?: string, faces?: PaintColorFaces) {
  return hex ? { backgroundColor: hex, ...(faces ? { backgroundImage: `conic-gradient(from -60deg, ${faces.top} 0deg 120deg, ${faces.right} 120deg 240deg, ${faces.left} 240deg 360deg)` } : {}) } : undefined;
}

export function paintColorSource(reference: PaintColorReference) {
  return sources[reference.sourceId as keyof typeof sources];
}

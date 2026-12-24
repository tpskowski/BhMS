import type { CollectionEntry, Paint, PaintCompany, PaintRecipe, PaintRecipeStep } from "./types";

export function groupRecipeSteps(steps: PaintRecipeStep[]) {
  const groups: { section: string; start: number; steps: PaintRecipeStep[] }[] = [];
  steps.forEach((step, index) => {
    const section = step.section?.trim() ?? "";
    const previous = groups.at(-1);
    if (previous && previous.section === section) previous.steps.push(step);
    else groups.push({ section, start: index + 1, steps: [step] });
  });
  return groups;
}

export const defaultPaintCompanyNames = [
  "AK Interactive",
  "Ammo by Mig",
  "Army Painter",
  "Citadel",
  "Monument Hobbies / Pro Acryl",
  "P3",
  "Reaper",
  "Scale75",
  "Tamiya",
  "Two Thin Coats",
  "Turbo Dork",
  "Vallejo",
] as const;

export const paintTypes = ["Acrylic", "Base", "Layer", "Dry", "Shade", "Contrast / speedpaint", "Wash", "Ink", "Metallic", "Technical", "Oil", "Pigment"] as const;

export const paintingTechniques = ["Prime", "Basecoat", "Layer", "Glaze", "Wash", "Drybrush", "Stipple", "Edge highlight", "Airbrush", "Weather", "Finish"] as const;

function slug(value: string) {
  return value.toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

export function createDefaultPaintCompanies(timestamp = new Date().toISOString()): PaintCompany[] {
  return defaultPaintCompanyNames.map((name) => ({
    id: `paint-company:${slug(name)}`,
    name,
    source: "builtin",
    createdAt: timestamp,
    updatedAt: timestamp,
  }));
}

export function recipePaintIds(recipe: PaintRecipe) {
  return [...new Set(recipe.steps.flatMap((step) => step.paintId ? [step.paintId] : []))];
}

export function missingPaintCount(recipe: PaintRecipe, paints: Paint[]) {
  const paintById = new Map(paints.map((paint) => [paint.id, paint]));
  return recipePaintIds(recipe).filter((paintId) => paintById.get(paintId)?.stock !== "owned").length;
}

export function modelsForFaction(entries: CollectionEntry[], factionId: string) {
  if (!factionId) return entries;
  return entries.filter((entry) => entry.factionId === factionId);
}

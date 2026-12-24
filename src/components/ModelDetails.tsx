import { Bird, Bot, Hexagon, Orbit, ShieldHalf, Swords } from "lucide-react";
import { recipePaintIds } from "../painting";
import type { Paint, PaintRecipe } from "../types";
import { PaintSwatch } from "./PaintSwatch";

const systemIcons = new Map([
  ["40k", ShieldHalf], ["Age of Sigmar", Swords], ["Battletech", Bot], ["30k", Bird], ["Legion", Orbit],
]);

export function GameSystem({ name }: { name?: string }) {
  const Icon = systemIcons.get(name ?? "") ?? Hexagon;
  return <span className="game-system"><Icon size={21} strokeWidth={1.55} aria-hidden="true" />{name || "Unassigned"}</span>;
}

export function RecipePalette({ recipe, paints, companies }: {
  recipe: PaintRecipe; paints: Map<string, Paint>; companies: Map<string, string>;
}) {
  const ids = recipePaintIds(recipe);
  if (!ids.length) return null;
  return <span className="recipe-palette" aria-hidden="true">
    {ids.slice(0, 4).map(id => {
      const paint = paints.get(id);
      return <PaintSwatch key={id} paint={paint} companyName={paint && companies.get(paint.companyId)} small />;
    })}
    {ids.length > 4 && <small>+{ids.length - 4}</small>}
  </span>;
}

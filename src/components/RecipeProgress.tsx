import { createContext, useContext, useLayoutEffect, useState, type ReactNode } from "react";
import type { PaintRecipe, PaintRecipeStep } from "../types";

type Checklist = { recipeId: string; checked: Map<string, PaintRecipeStep> };

function sameStep(a: PaintRecipeStep, b: PaintRecipeStep) {
  return a.section === b.section && a.area === b.area && a.technique === b.technique &&
    a.paintId === b.paintId && a.mix === b.mix && a.notes === b.notes;
}

// Live checkmarks belong to the current app session, never to the reusable recipe.
function useChecklistState() {
  return useState<Map<string, Checklist>>(() => new Map());
}
const Progress = createContext<ReturnType<typeof useChecklistState> | null>(null);

export function RecipeProgressProvider({ children }: { children: ReactNode }) {
  return <Progress.Provider value={useChecklistState()}>{children}</Progress.Provider>;
}

export function useRecipeProgress({ id: recipeId, steps }: PaintRecipe, modelId?: string) {
  const local = useChecklistState();
  const [progress, setProgress] = useContext(Progress) ?? local;
  const key = JSON.stringify([recipeId, modelId]);
  // A recipe edit affects every model using it. Reordering leaves the individual steps intact.
  useLayoutEffect(() => {
    setProgress(previous => {
      if (!previous.size) return previous;
      const current = new Map(steps.map(step => [step.id, step]));
      let next = previous;
      for (const [id, list] of previous) {
        if (list.recipeId !== recipeId) continue;
        const checked = new Map(list.checked);
        for (const [stepId, saved] of list.checked) {
          const step = current.get(stepId);
          if (!step || !sameStep(step, saved)) checked.delete(stepId);
        }
        if (checked.size === list.checked.size) continue;
        if (next === previous) next = new Map(previous);
        if (checked.size) next.set(id, { recipeId, checked });
        else next.delete(id);
      }
      return next;
    });
  }, [recipeId, steps, setProgress]);

  function update(step?: PaintRecipeStep) {
    setProgress(previous => {
      const next = new Map(previous);
      const checked = new Map(next.get(key)?.checked);
      if (!step) checked.clear();
      else if (checked.has(step.id)) checked.delete(step.id);
      else checked.set(step.id, step);
      if (checked.size) next.set(key, { recipeId, checked });
      else next.delete(key);
      return next;
    });
  }
  return { checked: progress.get(key)?.checked, toggle: update, reset: () => update() };
}

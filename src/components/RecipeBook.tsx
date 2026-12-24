import { useMemo, useState, type ReactNode } from "react";
import { ArrowLeft, BookOpen, Check, Clock3, Copy, Pencil, RotateCcw, Trash2 } from "lucide-react";
import { recipeFactionLabels } from "../catalog";
import { groupRecipeSteps, recipePaintIds } from "../painting";
import { PaintSecondaryName, PaintSwatch } from "./PaintSwatch";
import { RecipePalette } from "./ModelDetails";
import { useRecipeProgress } from "./RecipeProgress";
import { RecipeExampleImage } from "./RecipeExampleImage";
import type { CatalogItem, CollectionEntry, Paint, PaintCompany, PaintRecipe } from "../types";

export function RecipeBook({ selectedId, modelId, onSelect, search, onLog, recipes, paints, companies, entries, catalog, hasRecipes, onNew, onEdit, onCopy, onDelete }: {
  selectedId?: string; modelId?: string; onSelect?: (id?: string) => void; search?: ReactNode; onLog?: (recipe: PaintRecipe) => void;
  recipes: PaintRecipe[]; paints: Paint[]; companies: PaintCompany[]; entries: CollectionEntry[]; catalog: CatalogItem[];
  hasRecipes: boolean; onNew: () => void; onEdit: (recipe: PaintRecipe) => void;
  onCopy: (recipe: PaintRecipe) => void; onDelete: (recipe: PaintRecipe) => void;
}) {
  const [localId, setLocalId] = useState<string>();
  const select = onSelect ?? setLocalId;
  const paintById = useMemo(() => new Map(paints.map(p => [p.id, p])), [paints]);
  const companyById = useMemo(() => new Map(companies.map(c => [c.id, c.name])), [companies]);
  const recipe = recipes.find((item) => item.id === (onSelect ? selectedId : localId)) ?? recipes[0];
  const empty = <div className="painting-empty"><BookOpen size={26} />
    <strong>{hasRecipes ? "No recipes match that search" : "Your recipe book is empty"}</strong>
    <span>{hasRecipes ? "Try another recipe, faction, model or paint name." : "Write a reusable scheme with steps, paints and mixes. No session or date needed."}</span>
    <button className="text-button" type="button" onClick={onNew}>Write a recipe</button>
  </div>;
  if (!hasRecipes) return empty;
  return <div className="recipe-book">
    <nav className="recipe-book-index" aria-label="Saved recipes">
      {search}
      {recipes.map((item) => <button type="button" key={item.id} aria-label={`Open recipe ${item.name}`} aria-current={item.id === recipe?.id ? "true" : undefined}
        onClick={() => select(item.id)}>
        <div className={`recipe-index-title${item.image ? " has-image" : ""}`}>
          {item.image && <img src={item.image.dataUrl} alt="" loading="lazy" />}
          <strong>{item.name}</strong>
        </div>
        <span className="index-palette"><RecipePalette recipe={item} paints={paintById} companies={companyById} />
          <small>{item.steps.length} {item.steps.length === 1 ? "step" : "steps"}</small></span>
      </button>)}
    </nav>
    {recipe ? <RecipeReader key={recipe.id} recipe={recipe} modelId={modelId} paintById={paintById}
      onBack={() => select(undefined)} onLog={onLog && (() => onLog(recipe))} companies={companies} entries={entries} catalog={catalog}
      onEdit={() => onEdit(recipe)} onCopy={() => onCopy(recipe)} onDelete={() => onDelete(recipe)} /> : empty}
  </div>;
}

function RecipeReader({ recipe, modelId, paintById, companies, entries, catalog, onEdit, onCopy, onDelete, onBack, onLog }: {
  modelId?: string; onBack: () => void; onLog?: () => void;
  recipe: PaintRecipe; paintById: Map<string, Paint>; companies: PaintCompany[]; entries: CollectionEntry[]; catalog: CatalogItem[];
  onEdit: () => void; onCopy: () => void; onDelete: () => void;
}) {
  const [section, setSection] = useState<"method" | "paints">("method");
  const { checked, toggle, reset } = useRecipeProgress(recipe, modelId);
  const count = recipe.steps.filter(step => checked?.has(step.id)).length;
  const current = recipe.steps.find(step => !checked?.has(step.id));
  const model = modelId && entries.find(entry => entry.id === modelId);
  const companyName = (id: string) => companies.find((company) => company.id === id)?.name ?? "Unknown company";
  const paintIds = recipePaintIds(recipe);
  const usedPaints = paintIds.flatMap((id) => paintById.has(id) ? [paintById.get(id)!] : []);
  const groups = [...new Set(usedPaints.map((paint) => paint.companyId))].sort((a, b) => companyName(a).localeCompare(companyName(b)));
  const factions = recipeFactionLabels(recipe, catalog);
  const missingIds = paintIds.filter((id) => !paintById.has(id));
  return <article className="recipe-reader" aria-label={recipe.name}>
    <div className="reader-tools">
      <button className="recipe-back" onClick={onBack}><ArrowLeft size={17} />Recipe book</button>
      <div className="recipe-reader-actions">
        <button className="icon-button" type="button" onClick={onEdit} aria-label="Edit recipe" title="Edit recipe"><Pencil size={16} /></button>
        <button className="icon-button" type="button" onClick={onCopy} aria-label="Make a copy" title="Make a copy"><Copy size={16} /></button>
        <button className="icon-button" type="button" onClick={onDelete} aria-label={`Delete ${recipe.name}`} title="Delete recipe"><Trash2 size={16} /></button>
      </div>
    </div>
    <header className={`recipe-reader-heading${recipe.image ? " has-image" : ""}`}>
      {recipe.image && <RecipeExampleImage image={recipe.image} />}
      <div className="recipe-reader-title">
        <h2>{recipe.name}</h2>
        {recipe.description && <p className="recipe-prose">{recipe.description}</p>}
        {(factions.length > 0 || recipe.modelIds.length > 0) && <details className="recipe-details">
          <summary>{model ? model.name : factions[0] ?? "Details & links"} · {recipe.modelIds.length} linked {recipe.modelIds.length === 1 ? "record" : "records"}</summary>
          <dl className="recipe-associations">
            {factions.length > 0 && <div><dt>Factions</dt><dd>{factions.join(" / ")}</dd></div>}
            {recipe.modelIds.length > 0 && <div><dt>Models</dt><dd>{recipe.modelIds.map((id) => entries.find((entry) => entry.id === id)?.name ?? "Unavailable model").join(", ")}</dd></div>}
          </dl>
        </details>}
      </div>
    </header>
    <div className="recipe-reader-toolbar">
      <div className="recipe-section-switch" role="group" aria-label="Recipe sections">
        <button type="button" aria-pressed={section === "method"} onClick={() => setSection("method")}>Method <span>{recipe.steps.length}</span></button>
        <button type="button" aria-pressed={section === "paints"} onClick={() => setSection("paints")}>Paints <span>{paintIds.length}</span></button>
      </div>
      {onLog && <button className="text-button mobile-log" type="button" onClick={onLog}><Clock3 size={15} />Log session</button>}
    </div>
    {section === "method" ? <section aria-label="Recipe method">
      {recipe.steps.length > 0 && <div className="step-progress">
        <span aria-live="polite">{count} of {recipe.steps.length} steps</span>
        <progress aria-label="Recipe progress" max={recipe.steps.length} value={count} />
        {count > 0 && <button type="button" className="text-button" onClick={reset}><RotateCcw size={14} /> Reset steps</button>}
      </div>}
      {recipe.steps.length ? <div className="recipe-method-groups">{groupRecipeSteps(recipe.steps).map((group) => <div key={group.steps[0].id} className={`recipe-method-group${group.section ? " has-section" : ""}`} role={group.section ? "group" : undefined} aria-label={group.section || undefined}>
        {group.section && <div className="recipe-section-tag" aria-hidden="true"><span>{group.section}</span></div>}
        <ol className="recipe-method" start={group.start}>{group.steps.map((step, index) => {
        const paint = step.paintId ? paintById.get(step.paintId) : undefined;
        const showArea = step.area && step.area.trim().toLowerCase() !== group.section.toLowerCase();
        const done = Boolean(checked?.has(step.id));
        return <li key={step.id} value={group.start + index} className={done ? "done" : current === step ? "current" : undefined}>
          <button type="button" className="recipe-step-number" aria-pressed={done} onClick={() => toggle(step)}
            aria-label={`Step ${group.start + index}, ${showArea ? step.area : step.technique}`}>
            {done ? <Check size={16} /> : group.start + index}
          </button><div>
          <div className="recipe-method-heading"><h3>{showArea ? step.area : step.technique}</h3>{showArea && <span className="eyebrow">{step.technique}</span>}</div>
          {paint && <p className="recipe-ingredient"><PaintSwatch paint={paint} companyName={companyName(paint.companyId)} small />{paint.name}<small>{companyName(paint.companyId)}{paint.productCode ? ` · ${paint.productCode}` : ""}</small>
            {paint.stock !== "owned" && <strong className="ingredient-stock">{paint.stock === "wanted" ? "Wanted" : "Reference only"}</strong>}</p>}
          {step.paintId && !paint && <p>Linked paint is unavailable. Edit this step to choose a replacement.</p>}
          {step.mix && <p className="recipe-prose"><strong>Mix / ratio: </strong>{step.mix}</p>}
          {step.notes && <p className="recipe-prose">{step.notes}</p>}
        </div></li>;
      })}</ol></div>)}</div> : <p className="recipe-section-empty">No steps yet. Edit this recipe to write your method.</p>}
    </section> : <section className="recipe-paint-list" aria-label="Recipe paints">
      <p className="session-help">Unique paints used in this recipe.</p>
      {groups.map((companyId) => <section key={companyId}><h3>{companyName(companyId)}</h3><ul>
        {usedPaints.filter((paint) => paint.companyId === companyId).sort((a, b) => a.name.localeCompare(b.name)).map((paint) => <li key={paint.id} title={paint.stock === "owned" ? "In collection" : paint.stock === "wanted" ? "Wanted" : "Reference only"}>
          <PaintSwatch paint={paint} companyName={companyName(paint.companyId)} small />
          <div><strong>{paint.name}</strong><PaintSecondaryName paint={paint} companyName={companyName(paint.companyId)} /><small>{[paint.productCode, paint.paintType].filter(Boolean).join(" · ") || "No product details"}</small></div>
          <span className="recipe-paint-stock">{paint.stock === "owned" ? "In collection" : paint.stock === "wanted" ? "Wanted" : "Reference only"}</span>
        </li>)}
      </ul></section>)}
      {missingIds.length > 0 && <p>{missingIds.length} linked paint(s) unavailable. Review the method to replace them.</p>}
      {!paintIds.length && <p className="recipe-section-empty">No paints linked yet. Add paints to your library, then select them in the recipe steps.</p>}
    </section>}
  </article>;
}

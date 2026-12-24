import { useLiveQuery } from "dexie-react-hooks";
import { AnimatePresence, motion } from "framer-motion";
import {
  ArrowDown,
  ArrowUp,
  Beaker,
  BookOpen,
  Building2,
  Check,
  Clock3,
  CirclePlus,
  PackageCheck,
  Palette,
  Pencil,
  Plus,
  Search,
  ShoppingBasket,
  SwatchBook,
  Trash2,
  X,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { usePaintingData } from "../usePaintingData";
import { isPaintingModel } from "../collection-sections";
import { SessionDrawer } from "../components/PaintingSessions";
import { RecipeBook } from "../components/RecipeBook";
import { PaintSecondaryName, PaintSwatch } from "../components/PaintSwatch";
import { PaintChartsBrowser } from "../components/PaintChartsBrowser";
import { paintCharts } from "../paint-charts";
import { SuppliesNavigation } from "../components/SuppliesNavigation";
import { prepareRecipeImage } from "../recipe-image";
import { findPaintColorReference, paintColorSource } from "../paint-colors";
import { factionLabel, recipeFactionLabels } from "../catalog";
import { db, saveRecord, deleteRecords, getDataRevision } from "../db";
import { validationMessage } from "../../shared/data-schema.mjs";
import { paintingTechniques, paintTypes, recipePaintIds } from "../painting";
import type { CatalogItem, CollectionEntry, Paint, PaintCompany, PaintRecipe, PaintRecipeStep, PaintStockState } from "../types";

type PaintingView = "recipes" | "paints" | "charts";

const stockLabels: Record<PaintStockState, string> = {
  owned: "In collection",
  wanted: "Wanted",
  reference: "Reference only",
};

function alphabetical<T>(items: T[], label: (item: T) => string) {
  return [...items].sort((left, right) => label(left).localeCompare(label(right)));
}

function emptyStep(): PaintRecipeStep {
  return { id: crypto.randomUUID(), area: "", technique: "Basecoat" };
}

export function PaintDrawer({
  open,
  paint,
  companies,
  onClose,
}: {
  open: boolean;
  paint?: Paint;
  companies: PaintCompany[];
  onClose: () => void;
}) {
  const formRef = useRef<HTMLFormElement>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string>();
  const editRevision = useRef<number | undefined>(undefined);
  const [color, setColor] = useState(paint?.colorHex ?? "");
  const [identity, setIdentity] = useState({ name: paint?.name ?? "", productCode: paint?.productCode ?? "", paintType: paint?.paintType ?? "Acrylic", companyId: paint?.companyId ?? companies[0]?.id });
  const reference = findPaintColorReference(identity, companies.find((company) => company.id === identity.companyId)?.name);

  useEffect(() => {
    if (!open) return;
    editRevision.current = getDataRevision();
    setError(undefined);
    setColor(paint?.colorHex ?? "");
    setIdentity({ name: paint?.name ?? "", productCode: paint?.productCode ?? "", paintType: paint?.paintType ?? "Acrylic", companyId: paint?.companyId ?? companies[0]?.id });
  }, [open, paint?.id]);

  useEffect(() => {
    if (!open) return;
    const handleKey = (event: KeyboardEvent) => event.key === "Escape" && onClose();
    window.addEventListener("keydown", handleKey);
    window.setTimeout(() => formRef.current?.querySelector<HTMLInputElement>("input[name=name]")?.focus(), 80);
    return () => window.removeEventListener("keydown", handleKey);
  }, [open, onClose]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const now = new Date().toISOString();
    const record: Paint = {
      id: paint?.id ?? crypto.randomUUID(),
      companyId: String(form.get("companyId")),
      name: String(form.get("name") ?? "").trim(),
      productCode: String(form.get("productCode") ?? "").trim() || undefined,
      colorHex: color || undefined,
      paintType: String(form.get("paintType") ?? "").trim() || undefined,
      stock: String(form.get("stock")) as PaintStockState,
      quantity: Math.max(0, Number(form.get("quantity")) || 0),
      notes: String(form.get("notes") ?? "").trim() || undefined,
      createdAt: paint?.createdAt ?? now,
      updatedAt: now,
    };
    setSaving(true);
    try {
      await saveRecord("paints", record, editRevision.current);
      onClose();
    } catch (nextError) {
      setError(validationMessage(nextError));
    } finally {
      setSaving(false);
    }
  }

  return (
    <AnimatePresence>
      {open && (
        <>
          <motion.button className="drawer-scrim" aria-label="Close paint editor" onClick={onClose} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} />
          <motion.aside className="entry-drawer paint-drawer" role="dialog" aria-modal="true" aria-labelledby="paint-drawer-title" initial={{ x: "100%" }} animate={{ x: 0 }} exit={{ x: "100%" }} transition={{ type: "spring", stiffness: 360, damping: 38 }}>
            <header className="drawer-header">
              <div><span className="eyebrow">{paint ? "Edit paint" : "Add paint"}</span><h2 id="paint-drawer-title">{paint?.name ?? "Paint library"}</h2></div>
              <button className="icon-button" type="button" onClick={onClose} aria-label="Close"><X size={20} /></button>
            </header>
            <form ref={formRef} className="entry-form" onSubmit={save} onChange={(event) => {
              const form = new FormData(event.currentTarget);
              setIdentity({ name: String(form.get("name") ?? ""), productCode: String(form.get("productCode") ?? ""), paintType: String(form.get("paintType") ?? ""), companyId: String(form.get("companyId") ?? "") });
            }}>
              {error && <div role="alert" className="auth-error">{error}</div>}
              <label className="field field-wide"><span>Paint name</span><input name="name" required defaultValue={paint?.name} placeholder="e.g. Mephiston Red" /></label>
              <div className="field-grid">
                <label className="field"><span>Company</span><select name="companyId" required defaultValue={paint?.companyId ?? companies[0]?.id}>{companies.map((company) => <option key={company.id} value={company.id}>{company.name}</option>)}</select></label>
                <label className="field"><span>Product code</span><input name="productCode" defaultValue={paint?.productCode} placeholder="Optional" /></label>
                <label className="field"><span>Paint type</span><select name="paintType" defaultValue={paint?.paintType ?? "Acrylic"}>{paintTypes.map((type) => <option key={type}>{type}</option>)}</select></label>
                <label className="field"><span>Collection state</span><select name="stock" defaultValue={paint?.stock ?? "owned"}>{Object.entries(stockLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
                <label className="field"><span>Quantity</span><input name="quantity" type="number" min="0" step="1" defaultValue={paint?.quantity ?? 1} /></label>
                <label className="field paint-colour-field"><span>Custom colour (optional)</span><span className="paint-colour-control"><input type="color" value={/^#[0-9a-fA-F]{6}$/.test(color) ? color : reference?.colorHex ?? "#808080"} onChange={(event) => setColor(event.target.value)} aria-label="Paint colour" /><input value={color} onChange={(event) => setColor(event.target.value)} placeholder={reference?.colorHex ?? "No colour set"} pattern="#[0-9a-fA-F]{6}" aria-label="Paint colour hex value" /></span></label>
              </div>
              <div className="session-help" aria-live="polite">
                {reference ? <p>PDF swatch: <strong>{reference.colorFaces ? `Top ${reference.colorFaces.top} · Left ${reference.colorFaces.left} · Right ${reference.colorFaces.right}` : reference.colorHex}</strong>{reference.secondaryName && <> · {reference.name} / {reference.secondaryName}</>} · {reference.rangeId.replaceAll("-", " ")} · <a href={`${paintColorSource(reference).url}#page=${reference.page}`} target="_blank" rel="noreferrer">Source chart, page {reference.page}</a>. Approximate display colour; finish, opacity and screen settings affect appearance. {color ? "Your custom colour takes priority." : "Used automatically while custom colour is blank."}</p> : <p>No unambiguous PDF match. Check the company, name and product code, or set a custom colour. A range-specific company name can distinguish Air, Fanatic and Speedpaint.</p>}
                {color && <button className="text-button" type="button" onClick={() => setColor("")}>{reference ? "Use PDF colour" : "Clear custom colour"}</button>}
              </div>
              <div className="form-divider">Bench notes</div>
              <label className="field field-wide"><span>Notes</span><textarea name="notes" rows={4} defaultValue={paint?.notes} placeholder="Finish, consistency, equivalents, or anything useful at the bench." /></label>
              <div className="drawer-actions"><button className="button-secondary" type="button" onClick={onClose}>Cancel</button><button className="button-primary" type="submit" disabled={saving || !companies.length}>{saving ? "Saving…" : "Save paint"}</button></div>
            </form>
          </motion.aside>
        </>
      )}
    </AnimatePresence>
  );
}

export function RecipeDrawer({
  open,
  recipe,
  paints,
  companies,
  entries,
  catalog,
  onClose,
}: {
  open: boolean;
  recipe?: PaintRecipe;
  paints: Paint[];
  companies: PaintCompany[];
  entries: CollectionEntry[];
  catalog: CatalogItem[];
  onClose: () => void;
}) {
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [exampleImage, setExampleImage] = useState<PaintRecipe["image"]>();
  const [imageLoading, setImageLoading] = useState(false);
  const imageRequest = useRef(0);
  const [factions, setFactions] = useState<string[]>([]);
  const [unlinkedFactions, setUnlinkedFactions] = useState<string[]>([]);
  const [modelIds, setModelIds] = useState<string[]>([]);
  const [modelQuery, setModelQuery] = useState("");
  const [steps, setSteps] = useState<PaintRecipeStep[]>([emptyStep()]);
  const [editorSection, setEditorSection] = useState<"steps" | "details">("steps");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string>();
  const editRevision = useRef<number | undefined>(undefined);
  const formRef = useRef<HTMLFormElement>(null);
  const companyById = useMemo(() => new Map(companies.map((company) => [company.id, company.name])), [companies]);
  const allFactions = useMemo(() => alphabetical(catalog.filter((item) => item.type === "faction"), (item) => factionLabel(item, catalog)), [catalog]);
  const availableModels = useMemo(() => alphabetical(entries.filter((entry) =>
    (modelIds.includes(entry.id) || !factions.length || (entry.factionId && factions.includes(entry.factionId))) &&
    (!modelQuery || `${entry.name} ${entry.gameSystem ?? ""}`.toLowerCase().includes(modelQuery.toLowerCase()))), (entry) => entry.name), [entries, factions, modelIds, modelQuery]);
  const sortedPaints = useMemo(() => alphabetical(paints, (paint) => `${companyById.get(paint.companyId)} ${paint.name}`), [paints, companyById]);

  useEffect(() => {
    imageRequest.current += 1;
    setImageLoading(false);
    if (!open) return;
    editRevision.current = getDataRevision();
    setError(undefined);
    setName(recipe?.name ?? "");
    setDescription(recipe?.description ?? "");
    setExampleImage(recipe?.image);
    setFactions(recipe?.factionIds ?? []);
    setUnlinkedFactions(recipe?.factions ?? []);
    setModelIds(recipe?.modelIds ?? []);
    setModelQuery("");
    setSteps(recipe?.steps.length ? recipe.steps : [emptyStep()]);
    setEditorSection("steps");
    return () => { imageRequest.current += 1; };
  }, [open, recipe?.id]);

  useEffect(() => {
    if (!open) return;
    const handleKey = (event: KeyboardEvent) => event.key === "Escape" && onClose();
    window.addEventListener("keydown", handleKey);
    window.setTimeout(() => formRef.current?.querySelector<HTMLInputElement>("input[name=recipeName]")?.focus(), 80);
    return () => window.removeEventListener("keydown", handleKey);
  }, [open, onClose]);

  function updateStep(id: string, patch: Partial<PaintRecipeStep>) {
    setSteps((current) => current.map((step) => step.id === id ? { ...step, ...patch } : step));
  }

  async function chooseImage(file: File) {
    const request = ++imageRequest.current;
    setImageLoading(true);
    setError(undefined);
    try {
      const dataUrl = await prepareRecipeImage(file);
      if (imageRequest.current === request) setExampleImage({ dataUrl, alt: `Example paint scheme for ${name.trim() || "this recipe"}`.slice(0, 500) });
    } catch (nextError) {
      if (imageRequest.current === request) setError(nextError instanceof Error ? nextError.message : "Image could not be prepared.");
    } finally {
      if (imageRequest.current === request) setImageLoading(false);
    }
  }

  function moveStep(index: number, direction: -1 | 1) {
    const nextIndex = index + direction;
    if (nextIndex < 0 || nextIndex >= steps.length) return;
    setSteps((current) => {
      const next = [...current];
      [next[index], next[nextIndex]] = [next[nextIndex], next[index]];
      return next;
    });
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (imageLoading) return;
    const now = new Date().toISOString();
    setSaving(true);
    try {
      const record: PaintRecipe = {
        id: recipe?.id ?? crypto.randomUUID(),
        name: name.trim(),
        description: description.trim() || undefined,
        image: exampleImage ? { ...exampleImage, alt: exampleImage.alt.trim() || `Example paint scheme for ${name.trim()}`.slice(0, 500) } : undefined,
        factionIds: factions,
        factions: unlinkedFactions,
        modelIds,
        steps: steps.filter((step) => step.section?.trim() || step.area.trim() || step.paintId || step.mix?.trim() || step.notes?.trim())
          .map((step) => ({ ...step, section: step.section?.trim() || undefined })),
        createdAt: recipe?.createdAt ?? now,
        updatedAt: now,
      };
      await saveRecord("paintRecipes", record, editRevision.current);
      onClose();
    } catch (nextError) {
      setError(validationMessage(nextError));
    } finally {
      setSaving(false);
    }
  }

  return (
    <AnimatePresence>
      {open && (
        <>
          <motion.button className="drawer-scrim" aria-label="Close recipe editor" onClick={onClose} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} />
          <motion.aside className="entry-drawer recipe-drawer" role="dialog" aria-modal="true" aria-labelledby="recipe-drawer-title" initial={{ x: "100%" }} animate={{ x: 0 }} exit={{ x: "100%" }} transition={{ type: "spring", stiffness: 360, damping: 38 }}>
            <header className="drawer-header">
              <div><span className="eyebrow">{recipe ? "Edit recipe" : "New recipe"}</span><h2 id="recipe-drawer-title">{recipe?.name ?? "Write a paint scheme"}</h2></div>
              <button className="icon-button" type="button" onClick={onClose} aria-label="Close"><X size={20} /></button>
            </header>
            <form ref={formRef} className="entry-form recipe-form" onSubmit={save}>
              {error && <div role="alert" className="auth-error">{error}</div>}
              <label className="field field-wide"><span>Recipe name</span><input name="recipeName" required value={name} onChange={(event) => setName(event.target.value)} placeholder="e.g. Weathered Ultramarine armour" /></label>
              <div className="recipe-section-switch" role="group" aria-label="Recipe editor sections">
                <button type="button" aria-pressed={editorSection === "steps"} onClick={() => setEditorSection("steps")}>Steps</button>
                <button type="button" aria-pressed={editorSection === "details"} onClick={() => setEditorSection("details")}>Details & links</button>
              </div>
              <div hidden={editorSection !== "details"}>
              <label className="field field-wide"><span>Description</span><textarea rows={3} value={description} onChange={(event) => setDescription(event.target.value)} placeholder="The overall look, basing notes, or reference information." /></label>
              <div className="recipe-image-editor">
                <label className="field field-wide"><span>Example image</span><input type="file" aria-label="Example image" aria-describedby="recipe-image-help" accept="image/jpeg,image/png,image/webp" disabled={saving || imageLoading} onChange={(event) => {
                  const file = event.target.files?.[0];
                  event.target.value = "";
                  if (file) void chooseImage(file);
                }} /><small id="recipe-image-help">JPG, PNG or WebP, up to 10 MB. Resized automatically; saved with the recipe.</small></label>
                {imageLoading && <p role="status">Preparing image…</p>}
                {exampleImage && <>
                  <img src={exampleImage.dataUrl} alt={exampleImage.alt} className="recipe-image-editor-preview" />
                  <label className="field field-wide"><span>Image description</span><input maxLength={500} value={exampleImage.alt} onChange={(event) => setExampleImage({ ...exampleImage, alt: event.target.value })} /></label>
                  <button className="text-button" type="button" disabled={saving || imageLoading} onClick={() => setExampleImage(undefined)}>Remove image</button>
                </>}
              </div>

              <div className="form-divider">Link to your collection</div>
              <fieldset className="recipe-link-fieldset">
                <legend>Factions</legend>
                <div className="choice-chips">
                  {allFactions.length ? allFactions.map((faction) => {
                    const selected = factions.includes(faction.id);
                    return <button key={faction.id} type="button" aria-pressed={selected} className={selected ? "active" : ""} onClick={() => setFactions((current) => selected ? current.filter((value) => value !== faction.id) : [...current, faction.id])}>{selected && <Check size={12} />}{factionLabel(faction, catalog)}</button>;
                  }) : <p>Add factions to the Catalog or to collection records to link them here.</p>}
                </div>
                {unlinkedFactions.length > 0 && <div className="session-help"><p>These old labels are unlinked. Select the intended faction above, then remove its old label here.</p>{unlinkedFactions.map((value, index) => <p key={`${value}:${index}`}>{value} <button className="text-button" type="button" aria-label={`Remove unlinked label ${value}`} onClick={() => setUnlinkedFactions((current) => current.filter((_, candidate) => candidate !== index))}>Remove label</button></p>)}</div>}
              </fieldset>
              <fieldset className="recipe-link-fieldset model-picker">
                <legend>Models {factions.length ? "in selected factions" : ""}</legend>
                <label className="model-search"><Search size={14} /><input value={modelQuery} onChange={(event) => setModelQuery(event.target.value)} placeholder="Search models" aria-label="Search linked models" /></label>
                <div>
                  {availableModels.length ? availableModels.slice(0, 100).map((entry) => <label key={entry.id}><input type="checkbox" checked={modelIds.includes(entry.id)} onChange={(event) => setModelIds((current) => event.target.checked ? [...current, entry.id] : current.filter((id) => id !== entry.id))} /><span>{entry.name}<small>{[entry.gameSystem, entry.faction].filter(Boolean).join(" · ") || "Unassigned"}</small></span></label>) : <p>No matching collection records.</p>}
                </div>
                <p className="session-help">{modelIds.length} model{modelIds.length === 1 ? "" : "s"} linked. {availableModels.length > 100 ? "Showing 100 matches; search to narrow the list." : "Existing links are kept when faction filters change."}</p>
                {modelIds.length > 0 && <div className="session-selected">{modelIds.map((id) => <button className="text-button" type="button" key={id} onClick={() => setModelIds((current) => current.filter((value) => value !== id))}>Unlink {entries.find((entry) => entry.id === id)?.name ?? id}</button>)}</div>}
              </fieldset>
              </div>
              <div hidden={editorSection !== "steps"}>
              <div className="form-divider">Ordered paint steps</div>
              <p className="session-help">Optional section tags group consecutive steps with the same label. Leave blank for ungrouped steps.</p>
              <datalist id="recipe-section-labels">{[...new Set(steps.map((step) => step.section?.trim()).filter(Boolean))].map((section) => <option key={section} value={section} />)}</datalist>
              {!paints.length && <p className="session-help">You can write a method without paints. Add owned, wanted or reference-only paints in the Paint library to link them here.</p>}
              <div className="recipe-steps">
                {steps.map((step, index) => {
                  const selectedPaint = paints.find((paint) => paint.id === step.paintId);
                  return (
                    <section className="recipe-step" key={step.id}>
                      <header><span>{String(index + 1).padStart(2, "0")}</span><strong>{step.area || "New step"}</strong><div><button type="button" onClick={() => moveStep(index, -1)} disabled={index === 0} aria-label="Move step up"><ArrowUp size={14} /></button><button type="button" onClick={() => moveStep(index, 1)} disabled={index === steps.length - 1} aria-label="Move step down"><ArrowDown size={14} /></button><button type="button" onClick={() => setSteps((current) => current.filter((candidate) => candidate.id !== step.id))} disabled={steps.length === 1} aria-label="Remove step"><Trash2 size={14} /></button></div></header>
                      <div className="recipe-step-grid">
                        <label className="field field-wide"><span>Section tag (optional)</span><input list="recipe-section-labels" maxLength={120} value={step.section ?? ""} onChange={(event) => updateStep(step.id, { section: event.target.value })} placeholder="e.g. Red Armour" /></label>
                        <label className="field"><span>Area</span><input value={step.area} onChange={(event) => updateStep(step.id, { area: event.target.value })} placeholder="Armour, leather, base…" /></label>
                        <label className="field"><span>Technique</span><select value={step.technique} onChange={(event) => updateStep(step.id, { technique: event.target.value })}>{paintingTechniques.map((technique) => <option key={technique}>{technique}</option>)}</select></label>
                        <label className="field field-wide"><span>Paint</span><span className="paint-select-wrap"><PaintSwatch paint={selectedPaint} companyName={selectedPaint ? companyById.get(selectedPaint.companyId) : undefined} small /><select value={step.paintId ?? ""} onChange={(event) => updateStep(step.id, { paintId: event.target.value || undefined })}><option value="">No specific paint</option>{sortedPaints.map((paint) => <option key={paint.id} value={paint.id}>{companyById.get(paint.companyId)} · {paint.name}{paint.stock === "wanted" ? " — wanted" : paint.stock === "reference" ? " — reference" : ""}</option>)}</select></span></label>
                        <label className="field"><span>Mix / ratio</span><input value={step.mix ?? ""} onChange={(event) => updateStep(step.id, { mix: event.target.value || undefined })} placeholder="2:1 with white" /></label>
                        <label className="field field-wide"><span>Instructions</span><textarea rows={3} value={step.notes ?? ""} onChange={(event) => updateStep(step.id, { notes: event.target.value || undefined })} placeholder="How to apply it, thinning, drying, and what to watch for…" /></label>
                      </div>
                    </section>
                  );
                })}
              </div>
              <button className="recipe-add-step" type="button" onClick={() => setSteps((current) => [...current, { ...emptyStep(), section: current.at(-1)?.section }])}><CirclePlus size={16} /> Add another step</button>
              </div>
              <div className="drawer-actions"><button className="button-secondary" type="button" onClick={onClose}>Cancel</button><button className="button-primary" type="submit" disabled={saving || imageLoading || !name.trim()}>{saving ? "Saving…" : "Save recipe"}</button></div>
            </form>
          </motion.aside>
        </>
      )}
    </AnimatePresence>
  );
}

export function PaintingPage({ paintLibrary = false, recipeId, modelId, onSelectRecipe, onSessionSaved }: {
  paintLibrary?: boolean; recipeId?: string; modelId?: string;
  onSelectRecipe?: (id?: string) => void; onSessionSaved?: () => void;
}) {
  const [localId, setLocalId] = useState<string>();
  const selectedId = onSelectRecipe ? recipeId : localId;
  const [session, setSession] = useState<PaintRecipe>();
  const { entries, recipes, paints, companies, loading } = usePaintingData();
  const catalogItems = useLiveQuery(() => db.customCatalog.toArray(), [], []);
  const [view, setView] = useState<PaintingView>(paintLibrary ? "paints" : "recipes");
  const [query, setQuery] = useState("");
  const [companyFilter, setCompanyFilter] = useState("all");
  const [stockFilter, setStockFilter] = useState<PaintStockState | "all">("all");
  const [editingPaint, setEditingPaint] = useState<Paint>();
  const [paintDrawerOpen, setPaintDrawerOpen] = useState(false);
  const [editingRecipe, setEditingRecipe] = useState<PaintRecipe>();
  const [recipeDrawerOpen, setRecipeDrawerOpen] = useState(false);
  const [message, setMessage] = useState<string>();
  const companyById = useMemo(() => new Map(companies.map((company) => [company.id, company.name])), [companies]);

  const visiblePaints = useMemo(() => alphabetical(paints.filter((paint) => {
    const searchText = `${paint.name} ${findPaintColorReference(paint, companyById.get(paint.companyId))?.secondaryName ?? ""} ${paint.productCode ?? ""} ${companyById.get(paint.companyId) ?? ""}`.toLowerCase();
    return (!query || searchText.includes(query.toLowerCase())) && (companyFilter === "all" || paint.companyId === companyFilter) && (stockFilter === "all" || paint.stock === stockFilter);
  }), (paint) => `${companyById.get(paint.companyId)} ${paint.name}`), [paints, companyById, query, companyFilter, stockFilter]);

  const visibleRecipes = useMemo(() => alphabetical(recipes.filter((recipe) => {
    const linkedModels = entries.filter((entry) => recipe.modelIds.includes(entry.id)).map((entry) => entry.name);
    const linkedPaints = paints.filter((paint) => recipePaintIds(recipe).includes(paint.id)).map((paint) => `${paint.name} ${paint.productCode ?? ""} ${companyById.get(paint.companyId) ?? ""}`);
    return [recipe.name, recipe.description, ...recipeFactionLabels(recipe, catalogItems), ...linkedModels, ...linkedPaints, ...recipe.steps.flatMap((step) => [step.section, step.area, step.technique, step.mix, step.notes])].filter(Boolean).join(" ").toLowerCase().includes(query.toLowerCase());
  }), (recipe) => recipe.name), [recipes, query, catalogItems, entries, paints, companyById]);

  if (loading) return <p className="page muted" role="status">Loading {paintLibrary ? "paints" : "recipe book"}…</p>;
  const selectedRecipe = visibleRecipes.find(r => r.id === selectedId) ?? visibleRecipes[0];
  const reading = Boolean(selectedId && selectedRecipe?.id === selectedId);
  const selectedModel = reading && modelId && selectedRecipe?.modelIds.includes(modelId)
    && entries.some(entry => entry.id === modelId && isPaintingModel(entry)) ? modelId : undefined;
  function selectRecipe(id?: string) {
    if (onSelectRecipe) onSelectRecipe(id);
    else setLocalId(id);
    // The reader starts above later entries in the desktop index as well.
    document.documentElement.scrollTop = 0;
  }

  function openNew() {
    if (view === "paints") {
      setEditingPaint(undefined);
      setPaintDrawerOpen(true);
    } else {
      setEditingRecipe(undefined);
      setRecipeDrawerOpen(true);
    }
  }

  async function addCompany() {
    const name = window.prompt("Paint company name")?.trim();
    if (!name) return;
    if (companies.some((company) => company.name.toLowerCase() === name.toLowerCase())) {
      setMessage(`${name} is already in the paint library.`);
      return;
    }
    const now = new Date().toISOString();
    const company: PaintCompany = { id: crypto.randomUUID(), name, source: "user", createdAt: now, updatedAt: now };
    await saveRecord("paintCompanies", company);
    setMessage(`${name} added. It is now available when adding paints.`);
  }

  async function deletePaint(paint: Paint) {
    const recipeCount = recipes.filter((recipe) => recipePaintIds(recipe).includes(paint.id)).length;
    if (recipeCount) { setMessage(`This paint is used by ${recipeCount} recipe(s). Remove or replace those references before deleting it.`); return; }
    if (!window.confirm(`Remove “${paint.name}” from the paint library?`)) return;
    await deleteRecords("paints", [paint.id]);
  }

  async function deleteRecipe(recipe: PaintRecipe) {
    if (!window.confirm(`Remove the recipe “${recipe.name}”?`)) return;
    await deleteRecords("paintRecipes", [recipe.id]);
    if (selectedId === recipe.id) selectRecipe();
  }

  function run(action: Promise<void>) {
    void action.catch((error: unknown) => setMessage(validationMessage(error)));
  }

  function copyRecipe(recipe: PaintRecipe) {
    const now = new Date().toISOString();
    setEditingRecipe({ ...recipe, id: crypto.randomUUID(), name: `${recipe.name.slice(0, 190)} (copy)`,
      modelIds: [], steps: recipe.steps.map((step) => ({ ...step, id: crypto.randomUUID() })), createdAt: now, updatedAt: now });
    setRecipeDrawerOpen(true);
  }

  return (
    <motion.section className={`page painting-page${!paintLibrary ? " recipe-workspace" : ""}${reading && view === "recipes" ? " reading" : ""}`} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}>
      <header className="workspace-heading">
        <div>{paintLibrary && <span className="eyebrow">Account inventory</span>}<h1>{paintLibrary ? "Supplies" : "Recipe book"}</h1>{paintLibrary && <p>Paints, inks and mediums in your paint library.</p>}</div>
        {view !== "charts" && <div className="button-row">
          <button className={view === "recipes" && selectedRecipe ? "button-secondary" : "button-primary"} type="button" onClick={openNew}>
            <Plus size={17} />{view === "paints" ? "Add paint" : <span>New<span className="wide-label"> recipe</span></span>}
          </button>
          {view === "recipes" && selectedRecipe && <button type="button" className="button-primary desktop-log" onClick={() => setSession(selectedRecipe)}><Clock3 size={17} />Log session</button>}
        </div>}
      </header>

      {paintLibrary ? <SuppliesNavigation /> : <div className="painting-switch" role="tablist" aria-label="Recipe book view" onKeyDown={(event) => {
        const views: PaintingView[] = ["recipes", "paints", "charts"];
        const next = event.key === "Home" ? 0 : event.key === "End" ? views.length - 1 : event.key === "ArrowRight" ? (views.indexOf(view) + 1) % views.length : event.key === "ArrowLeft" ? (views.indexOf(view) + views.length - 1) % views.length : undefined;
        if (next === undefined) return;
        event.preventDefault(); setView(views[next]); setQuery("");
        document.getElementById(`painting-tab-${views[next]}`)?.focus();
      }}>
        <button id="painting-tab-recipes" aria-controls="painting-panel" tabIndex={view === "recipes" ? 0 : -1} type="button" className={view === "recipes" ? "active" : ""} onClick={() => { setView("recipes"); setQuery(""); }} role="tab" aria-selected={view === "recipes"}><BookOpen size={17} /><span>Recipes<small>{recipes.length} schemes</small></span></button>
        <button id="painting-tab-paints" aria-controls="painting-panel" tabIndex={view === "paints" ? 0 : -1} type="button" className={view === "paints" ? "active" : ""} onClick={() => { setView("paints"); setQuery(""); }} role="tab" aria-selected={view === "paints"}><Palette size={17} /><span>Paint library<small>{paints.length} colours</small></span></button>
        <button id="painting-tab-charts" aria-controls="painting-panel" tabIndex={view === "charts" ? 0 : -1} type="button" className={view === "charts" ? "active" : ""} onClick={() => { setView("charts"); setQuery(""); }} role="tab" aria-selected={view === "charts"}><SwatchBook size={17} /><span>Paint charts<small>{paintCharts.length} charts</small></span></button>
      </div>}

      {message && <button className="catalog-message" type="button" onClick={() => setMessage(undefined)}>{message}</button>}

      <div id="painting-panel" role={paintLibrary ? "region" : "tabpanel"} aria-label={paintLibrary ? "Paint library" : undefined} aria-labelledby={paintLibrary ? undefined : `painting-tab-${view}`}>
      {view === "paints" && <section className="paint-metrics" aria-label="Paint library summary">
        <div><PackageCheck size={16} /><span>In collection</span><strong>{paints.filter((paint) => paint.stock === "owned").length}</strong></div>
        <div><ShoppingBasket size={16} /><span>Wanted</span><strong>{paints.filter((paint) => paint.stock === "wanted").length}</strong></div>
        <div><Building2 size={16} /><span>Companies</span><strong>{companies.length}</strong></div>
        <div><Beaker size={16} /><span>Recipe steps</span><strong>{recipes.reduce((total, recipe) => total + recipe.steps.length, 0)}</strong></div>
      </section>}

      {view === "paints" && <div className="paint-toolbar">
        <label className="search-field"><Search size={16} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search paints, codes, or companies" aria-label={`Search ${view}`} />{query && <button type="button" onClick={() => setQuery("")} aria-label="Clear search"><X size={14} /></button>}</label>
          <label className="filter-field"><Building2 size={14} /><select value={companyFilter} onChange={(event) => setCompanyFilter(event.target.value)} aria-label="Filter by paint company"><option value="all">All companies</option>{alphabetical(companies, (company) => company.name).map((company) => <option key={company.id} value={company.id}>{company.name}</option>)}</select></label>
          <label className="filter-field"><PackageCheck size={14} /><select value={stockFilter} onChange={(event) => setStockFilter(event.target.value as PaintStockState | "all")} aria-label="Filter by collection state"><option value="all">All states</option>{Object.entries(stockLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
          <button className="button-secondary paint-company-add" type="button" onClick={() => run(addCompany())}><Plus size={15} /> Company</button>
      </div>}

      {view === "charts" ? <PaintChartsBrowser /> : view === "paints" ? (
        <div className="paint-ledger">
          <p className="session-help">PDF swatches are approximate display colours, not physical paint matches. Custom colours take priority; unknown or ambiguous matches stay uncoloured.</p>
          <div className="paint-ledger-head"><span>Colour</span><span>Paint</span><span>Company</span><span>Type</span><span>State</span><span aria-hidden="true" /></div>
          <AnimatePresence initial={false}>
            {visiblePaints.map((paint) => <motion.article className="paint-row" key={paint.id} layout initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, height: 0 }}>
              <PaintSwatch paint={paint} companyName={companyById.get(paint.companyId)} />
              <button className="paint-name" type="button" onClick={() => { setEditingPaint(paint); setPaintDrawerOpen(true); }}><strong>{paint.name}</strong><PaintSecondaryName paint={paint} companyName={companyById.get(paint.companyId)} /><span>{paint.productCode ?? "No product code"}</span></button>
              <span>{companyById.get(paint.companyId) ?? "Unknown company"}</span>
              <span>{paint.paintType ?? "—"}</span>
              <span className={`stock-pill stock-${paint.stock}`}>{stockLabels[paint.stock]}{paint.stock === "owned" && paint.quantity > 1 ? ` · ${paint.quantity}` : ""}</span>
              <div className="paint-row-actions"><button type="button" onClick={() => { setEditingPaint(paint); setPaintDrawerOpen(true); }} aria-label={`Edit ${paint.name}`}><Pencil size={14} /></button><button type="button" onClick={() => run(deletePaint(paint))} aria-label={`Delete ${paint.name}`}><Trash2 size={14} /></button></div>
            </motion.article>)}
          </AnimatePresence>
          {!visiblePaints.length && <div className="painting-empty"><Palette size={24} /><strong>{paints.length ? "No paints match those filters" : "Your paint shelf is empty"}</strong><span>{paints.length ? "Try a different company or collection state." : "Add paints you own, want, or simply need as recipe references."}</span><button className="text-button" type="button" onClick={openNew}>Add the first paint</button></div>}
        </div>
      ) : (
        <RecipeBook recipes={visibleRecipes} paints={paints} companies={companies} entries={entries} catalog={catalogItems} hasRecipes={recipes.length > 0}
          selectedId={selectedId} modelId={selectedModel} onSelect={selectRecipe} onLog={setSession}
          search={<label className="search-field"><Search size={17} /><input value={query} onChange={event => setQuery(event.target.value)}
            placeholder="Search recipes…" aria-label="Search recipes" />{query && <button type="button" onClick={() => setQuery("")} aria-label="Clear search"><X size={14} /></button>}</label>}
          onNew={openNew} onEdit={(recipe) => { setEditingRecipe(recipe); setRecipeDrawerOpen(true); }} onCopy={copyRecipe} onDelete={(recipe) => run(deleteRecipe(recipe))} />
      )}

      </div>
      {session && <SessionDrawer entries={entries} recipes={recipes} initialRecipe={session} initialModelId={modelId}
        onClose={() => setSession(undefined)} onSaved={onSessionSaved} />}
      <PaintDrawer open={paintDrawerOpen} paint={editingPaint} companies={alphabetical(companies, (company) => company.name)} onClose={() => setPaintDrawerOpen(false)} />
      <RecipeDrawer open={recipeDrawerOpen} recipe={editingRecipe} paints={paints} companies={companies} entries={entries} catalog={catalogItems} onClose={() => setRecipeDrawerOpen(false)} />
    </motion.section>
  );
}

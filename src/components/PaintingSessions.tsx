import { motion, useReducedMotion } from "framer-motion";
import { Clock3, Pencil, Search, Trash2, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { isPaintingModel } from "../collection-sections";
import { formatQuantity } from "../quantity";
import { hobbyStatusLabels } from "../catalog";
import { getDataRevision, logSession, saveRecord } from "../db";
import { validationMessage } from "../../shared/data-schema.mjs";
import { hobbyStatuses, type CollectionEntry, type HobbyStatus, type PaintRecipe, type PaintingSession } from "../types";

function localDate() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

// Assign duplicate numbers before filtering so the labels stay consistent in search and history.
function sessionModels(entries: CollectionEntry[]) {
  const groups = new Map<string, CollectionEntry[]>();
  for (const entry of entries) {
    const key = JSON.stringify([entry.name, entry.legacy?.sheet, entry.legacy?.row]);
    const group = groups.get(key);
    if (group) group.push(entry);
    else groups.set(key, [entry]);
  }
  const byId = new Map<string, { entry: CollectionEntry; reference: string; label: string }>();
  for (const group of groups.values()) {
    group.forEach((entry, index) => {
      const source = entry.legacy && `${entry.legacy.sheet} · row ${entry.legacy.row}`;
      const number = group.length > 1 && `Record ${index + 1} of ${group.length}`;
      const reference = [source, number].filter(Boolean).join(" · ");
      const label = reference ? `${entry.name} (${reference})` : entry.name;
      byId.set(entry.id, { entry, reference, label });
    });
  }
  return byId;
}

export function SessionDrawer({ session, entries, recipes, initialRecipe, initialModelId, onClose, onSaved }: {
  initialRecipe?: PaintRecipe; initialModelId?: string; onSaved?: () => void;
  session?: PaintingSession; entries: CollectionEntry[]; recipes: PaintRecipe[]; onClose: () => void;
}) {
  const [revision] = useState(getDataRevision);
  const byId = useMemo(() => sessionModels(entries), [entries]);
  const models = useMemo(() => [...byId.values()].filter(({ entry }) => isPaintingModel(entry)), [byId]);
  const [initialModel] = useState(() => {
    if (!initialRecipe || session) return;
    const linked = initialRecipe.modelIds.filter(id => {
      const model = byId.get(id);
      return model && isPaintingModel(model.entry);
    });
    if (initialModelId !== undefined) return linked.includes(initialModelId) ? initialModelId : undefined;
    return linked.length === 1 ? linked[0] : undefined;
  });
  const [modelIds, setModelIds] = useState(() => session?.modelIds ?? (initialModel ? [initialModel] : []));
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(100);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string>();
  const formRef = useRef<HTMLFormElement>(null);
  const dialogRef = useRef<HTMLElement>(null);
  const saveInProgress = useRef(false);
  const reducedMotion = useReducedMotion();
  const matching = useMemo(() => {
    const term = query.trim().toLowerCase();
    return models.filter(({ entry, reference }) => !term || [
      entry.name, entry.faction, entry.gameSystem, hobbyStatusLabels[entry.hobbyStatus],
      reference, entry.acquiredAt, entry.storage,
    ].join(" ").toLowerCase().includes(term)).sort((a, b) => a.entry.name.localeCompare(b.entry.name));
  }, [models, query]);

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    formRef.current?.querySelector<HTMLInputElement>("input[name=title]")?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !saveInProgress.current) { event.preventDefault(); onClose(); }
      if (event.key !== "Tab") return;
      const focusable = Array.from(dialogRef.current?.querySelectorAll<HTMLElement>("*") ?? [])
        .filter((element) => element.tabIndex >= 0 && !element.hasAttribute("disabled"));
      const first = focusable[0], last = focusable.at(-1);
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
    };
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("keydown", onKey); previous?.focus(); };
  }, [onClose]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saveInProgress.current) return;
    if (!modelIds.length) { setError("Choose at least one model for this session."); return; }
    const form = new FormData(event.currentTarget);
    const fields = {
      title: String(form.get("title") ?? "").trim(), date: String(form.get("date")),
      durationMinutes: form.get("duration") ? Number(form.get("duration")) : undefined,
      notes: String(form.get("notes") ?? "").trim() || undefined,
    };
    setError(undefined);
    setSaving(true);
    saveInProgress.current = true;
    try {
      if (session) {
        await saveRecord("paintingSessions", { ...session, ...fields, updatedAt: new Date().toISOString() }, revision);
      } else {
        await logSession({ ...fields, id: crypto.randomUUID(), modelIds,
          recipeId: String(form.get("recipeId") ?? "") || undefined,
          hobbyStatus: (String(form.get("hobbyStatus") ?? "") || undefined) as HobbyStatus | undefined,
        }, revision);
      }
      onClose();
      onSaved?.();
    } catch (nextError) { setError(validationMessage(nextError)); }
    finally { setSaving(false); saveInProgress.current = false; }
  }

  return <>
    <button className="drawer-scrim" aria-label="Close session editor" disabled={saving} onClick={onClose} />
    <motion.aside ref={dialogRef} className="entry-drawer recipe-drawer session-drawer" role="dialog" aria-modal="true" aria-labelledby="session-title"
      initial={{ x: reducedMotion ? 0 : "100%" }} animate={{ x: 0 }} transition={{ type: "spring", stiffness: 360, damping: 38 }}>
      <header className="drawer-header"><div><span className="eyebrow">Painting session</span><h2 id="session-title">{session ? "Edit session" : "Log session"}</h2></div><button className="icon-button" type="button" disabled={saving} onClick={onClose} aria-label="Close"><X size={20} /></button></header>
      <form ref={formRef} className="entry-form" onSubmit={save}>
        {error && <div role="alert" className="auth-error">{error}</div>}
        <label className="field field-wide"><span>Session title</span><input name="title" required maxLength={500} defaultValue={session?.title ?? initialRecipe?.name} placeholder="e.g. Armour highlights" /></label>
        <div className="field-grid">
          <label className="field"><span>Date</span><input name="date" type="date" required defaultValue={session?.date ?? localDate()} /></label>
          <label className="field"><span>Time spent (minutes)</span><input name="duration" type="number" min="1" max="1440" step="1" defaultValue={session?.durationMinutes} placeholder="Optional" /></label>
        </div>
        <div className="form-divider">Models worked on</div>
        {!session && <fieldset className="recipe-link-fieldset model-picker">
          <legend>Choose models ({modelIds.length} selected)</legend>
          {initialModelId !== undefined && !initialModel && !modelIds.length &&
            <p className="model-warning" role="status">The model in this link is no longer available for this recipe. Choose a model to continue.</p>}
          <label className="model-search"><Search size={15} />
            <input value={query} onChange={event => { setQuery(event.target.value); setLimit(100); }}
              placeholder="Model, status or source row…" aria-label="Search session models" />
          </label>
          <div>{matching.slice(0, limit).map(({ entry, reference }) => <label key={entry.id}>
            <input type="checkbox" checked={modelIds.includes(entry.id)} onChange={event => {
              const checked = event.target.checked;
              setModelIds(current => checked ? [...current, entry.id] : current.filter(id => id !== entry.id));
            }} />
            <span>{entry.name} × {formatQuantity(entry.quantity)}
              <small className="model-identity"><b className={`status-dot status-${entry.hobbyStatus}`}>{hobbyStatusLabels[entry.hobbyStatus]}</b>
                {reference && <span>{reference}</span>}</small>
              <small>{[entry.gameSystem, entry.faction, entry.acquiredAt, entry.storage].filter(Boolean).join(" · ") || "Unassigned"}</small>
            </span>
          </label>)}</div>
          {!matching.length && <p>{models.length ? "No matching models." : "Add an owned miniature, terrain piece or collectible before logging a session."}</p>}
          {matching.length > limit && <button className="text-button" type="button" onClick={() => setLimit(limit + 100)}>
            Show more models ({limit} of {matching.length})
          </button>}
        </fieldset>}
        <div className="session-selected">{modelIds.map(id => {
          const label = byId.get(id)?.label ?? id;
          return <span key={id}>{label}{!session && <button type="button" onClick={() => setModelIds(current => current.filter(value => value !== id))}
            aria-label={`Unlink ${label}`}><X size={12} /></button>}</span>;
        })}</div>
        {!session ? <>
          <label className="field field-wide"><span>Recipe used</span><select name="recipeId" defaultValue={initialRecipe?.id ?? ""}><option value="">No recipe</option>{[...recipes].sort((a, b) => a.name.localeCompare(b.name)).map((recipe) => <option key={recipe.id} value={recipe.id}>{recipe.name}</option>)}</select></label>
          <p className="session-help">A copy of the recipe and paint names will be saved with this session. Reference-only paints work too.</p>
          <label className="field field-wide"><span>Update selected models to</span><select name="hobbyStatus" defaultValue=""><option value="">Leave model status unchanged</option>{hobbyStatuses.map((status) => <option key={status} value={status}>{hobbyStatusLabels[status]}</option>)}</select></label>
          <p className="session-help">Optional. Applies to every selected collection record, including its full quantity. Painted also sets its painted date to the session date.</p>
        </> : <p className="session-help">Models and the saved recipe stay fixed. Editing or deleting a session does not change model statuses or painted dates.</p>}
        <label className="field field-wide"><span>Session notes</span><textarea name="notes" rows={5} maxLength={20000} defaultValue={session?.notes} placeholder="What worked, what needs another pass, what to try next…" /></label>
        <div className="drawer-actions"><button className="button-secondary" type="button" disabled={saving} onClick={onClose}>Cancel</button><button className="button-primary" type="submit" disabled={saving || !modelIds.length}>{saving ? "Saving…" : session ? "Save session" : "Log session"}</button></div>
      </form>
    </motion.aside>
  </>;
}

export function SessionLedger({ sessions, entries, query, onEdit, onDelete, onNew }: {
  sessions: PaintingSession[]; entries: CollectionEntry[]; query: string;
  onEdit: (session: PaintingSession) => void; onDelete: (session: PaintingSession) => void; onNew: () => void;
}) {
  const byId = useMemo(() => sessionModels(entries), [entries]);
  const visible = sessions.filter((session) => [session.title, session.date, session.notes, session.recipeSnapshot?.name,
    ...session.modelIds.map((id) => { const model = byId.get(id); return `${model?.label ?? ""} ${model?.entry.faction ?? ""}`; }),
  ].join(" ").toLowerCase().includes(query.toLowerCase())).sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));
  return <section className="session-ledger" aria-label="Painting sessions">
    {visible.length > 0 && <p className="session-totals">{visible.length} session{visible.length === 1 ? "" : "s"} · {visible.reduce((sum, session) => sum + (session.durationMinutes ?? 0), 0).toLocaleString()} minutes recorded{query ? " in these results" : ""}</p>}
    {visible.map((session) => <article className="session-row" key={session.id}>
      <div className="session-when"><time dateTime={session.date}>{new Date(`${session.date}T12:00:00`).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}</time><span>{session.durationMinutes ? `${session.durationMinutes} min` : "Time not recorded"}</span></div>
      <div className="session-main"><h2>{session.title}</h2><p className="session-models">{session.modelIds.map((id) => byId.get(id)?.label ?? "Unknown model").join(" · ")}</p>
        {session.notes && <p className="session-notes">{session.notes}</p>}
        {session.statusApplied && <p className="session-help">Status applied when logged: {hobbyStatusLabels[session.statusApplied]}</p>}
        {session.recipeSnapshot && <details className="session-recipe"><summary>Saved recipe · {session.recipeSnapshot.name}</summary>
          <p className="session-help">Historical copy — later library changes do not update these steps.</p>
          {session.recipeSnapshot.description && <p className="session-notes">{session.recipeSnapshot.description}</p>}
          <ol>{session.recipeSnapshot.steps.map((step) => <li key={step.id}><strong>{step.area ? `${step.area} · ` : ""}{step.technique}</strong><span>{step.paint ? `${step.paint.companyName} · ${step.paint.name}${step.paint.productCode ? ` (${step.paint.productCode})` : ""}` : "No specific paint"}</span>{step.mix && <span>Mix: {step.mix}</span>}{step.notes && <span>{step.notes}</span>}</li>)}</ol>
          {!session.recipeSnapshot.steps.length && <p className="session-help">No steps were recorded in this recipe.</p>}
        </details>}
      </div>
      <div className="paint-row-actions"><button type="button" onClick={() => onEdit(session)} aria-label={`Edit ${session.title}`}><Pencil size={14} /></button><button type="button" onClick={() => onDelete(session)} aria-label={`Delete ${session.title}`}><Trash2 size={14} /></button></div>
    </article>)}
    {!visible.length && <div className="painting-empty"><Clock3 size={24} /><strong>{sessions.length ? "No sessions match that search" : "Your next session starts here"}</strong><span>Keep a dated record of the models and recipes you worked on.</span><button className="text-button" type="button" onClick={onNew}>Log a session</button></div>}
  </section>;
}

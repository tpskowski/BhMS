import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { useLiveQuery } from "dexie-react-hooks";
import { Box, CalendarDays, ChevronDown, Info, Minus, NotebookPen, Plus, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import {
  catalogOptionsForParent,
  categoryLabels,
  hobbyStatusLabels,
  ownershipLabels,
} from "../catalog";
import { db, saveEntry, getDataRevision } from "../db";
import { validationMessage } from "../../shared/data-schema.mjs";
import { CatalogField, type CatalogSelection } from "./CatalogField";
import { collectionSections } from "../collection-sections";
import {
  entryCategories,
  hobbyStatuses,
  ownershipStates,
  type CollectionEntry,
  type CatalogItemType,
  type EntryCategory,
  type HobbyStatus,
  type OwnershipState,
} from "../types";

interface EntryDrawerProps {
  open: boolean;
  entry?: CollectionEntry;
  defaultOwnership: OwnershipState;
  defaultCategory?: EntryCategory;
  onClose: () => void;
}

function optionalText(form: FormData, key: string) {
  const value = String(form.get(key) ?? "").trim();
  return value || undefined;
}

function optionalNumber(form: FormData, key: string) {
  const value = String(form.get(key) ?? "").trim();
  if (!value) return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function classifications(entry?: CollectionEntry): Record<CatalogItemType, CatalogSelection> {
  return {
    manufacturer: { id: entry?.manufacturerId, text: entry?.manufacturer ?? "" },
    gameSystem: { id: entry?.gameSystemId, text: entry?.gameSystem ?? "" },
    faction: { id: entry?.factionId, text: entry?.faction ?? "" },
    material: { id: entry?.materialId, text: entry?.material ?? "" },
  };
}

export function EntryDrawer({ open, entry, defaultOwnership, defaultCategory = "miniature", onClose }: EntryDrawerProps) {
  const reduceMotion = useReducedMotion();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string>();
  const editRevision = useRef<number | undefined>(undefined);
  const [classification, setClassification] = useState(() => classifications(entry));
  const [category, setCategory] = useState(entry?.category ?? defaultCategory);
  const [boxedSet, setBoxedSet] = useState(entry?.boxedSet ?? "");
  const [quantity, setQuantity] = useState(String(entry?.quantity ?? 1));
  function adjustQuantity(delta: number) {
    setQuantity(String(Math.max(0, Math.min(1000000, (Number(quantity) || 0) + delta))));
  }
  const formRef = useRef<HTMLFormElement>(null);
  const catalogItems = useLiveQuery(() => db.customCatalog.toArray(), [], []);
  const companies = useMemo(() => catalogOptionsForParent(catalogItems, "manufacturer"), [catalogItems]);
  const systemOptions = useMemo(() => catalogOptionsForParent(catalogItems, "gameSystem"), [catalogItems]);
  const factionOptions = useMemo(() => catalogItems.filter((item) => item.type === "faction" && (!item.parentId || item.parentId === classification.gameSystem.id)).sort((a, b) => a.value.localeCompare(b.value)), [catalogItems, classification.gameSystem.id]);
  const materialOptions = useMemo(() => catalogOptionsForParent(catalogItems, "material"), [catalogItems]);

  useEffect(() => {
    if (!open || saving) return;
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [open, onClose, saving]);

  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement;
    formRef.current?.querySelector<HTMLInputElement>("input")?.focus();
    editRevision.current = getDataRevision();
    setError(undefined);
    return () => { if (previous instanceof HTMLElement) previous.focus({ preventScroll: true }); };
  }, [open, entry?.id]);

  useEffect(() => {
    if (!open) return;
    setClassification(classifications(entry));
    setQuantity(String(entry?.quantity ?? 1));
    setCategory(entry?.category ?? defaultCategory);
    setBoxedSet(entry?.boxedSet ?? "");
  }, [open, entry?.id, defaultCategory]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    const form = new FormData(event.currentTarget);
    try {
      await saveEntry({
        id: entry?.id,
        name: String(form.get("name") ?? "").trim(),
        category: String(form.get("category")) as EntryCategory,
        ownership: String(form.get("ownership")) as OwnershipState,
        quantity: String(form.get("quantity") ?? "").trim() === "?" ? "?" : Number(form.get("quantity")),
        unitScore: optionalNumber(form, "unitScore"),
        manufacturer: classification.manufacturer.text.trim() || undefined,
        manufacturerId: classification.manufacturer.id,
        gameSystem: classification.gameSystem.text.trim() || undefined,
        gameSystemId: classification.gameSystem.id,
        faction: classification.faction.text.trim() || undefined,
        factionId: classification.faction.id,
        material: classification.material.text.trim() || undefined,
        materialId: classification.material.id,
        itemType: optionalText(form, "itemType"),
        loadout: optionalText(form, "loadout"),
        boxedSet: boxedSet.trim() || undefined,
        hobbyStatus: String(form.get("hobbyStatus")) as HobbyStatus,
        acquiredAt: optionalText(form, "acquiredAt"),
        paintedAt: optionalText(form, "paintedAt"),
        msrp: optionalNumber(form, "msrp"),
        paid: optionalNumber(form, "paid"),
        notes: optionalText(form, "notes"),
        storage: optionalText(form, "storage"),
        seller: optionalText(form, "seller"),
        legacy: entry?.legacy,
      }, editRevision.current);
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
          <motion.button
            className="drawer-scrim"
            aria-label="Close entry editor"
            tabIndex={-1}
            disabled={saving}
            onClick={onClose}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
          />
          <motion.aside
            className="entry-drawer record-editor"
            role="dialog"
            aria-modal="true"
            aria-labelledby="entry-drawer-title"
            onKeyDown={event => {
              if (event.key !== "Tab") return;
              const stops = Array.from(event.currentTarget.querySelectorAll<HTMLElement>("button, input, select, textarea, summary"))
                .filter(control => !control.matches(":disabled") && control.getClientRects().length);
              const first = stops[0], last = stops.at(-1);
              if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
              if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
            }}
            initial={{ x: reduceMotion ? 0 : "100%" }}
            animate={{ x: 0 }}
            exit={{ x: reduceMotion ? 0 : "100%" }}
            transition={{ type: "spring", stiffness: 360, damping: 38 }}
          >
            {error && <div role="alert" className="auth-error">{error}</div>}
            <header className="drawer-header">
              <h2 id="entry-drawer-title">{entry ? "Edit record" : "Add record"}</h2>
              <button className="icon-button" type="button" disabled={saving} onClick={onClose} aria-label="Close">
                <X size={20} />
              </button>
            </header>

            <form key={entry?.id ?? "new"} ref={formRef} onSubmit={handleSubmit} className="entry-form"
              onInvalid={event => { if (event.target instanceof HTMLElement) event.target.closest("details")?.setAttribute("open", ""); }}>
              <div className="record-fields">
                <label className="field field-wide">
                  <span>Name</span>
                  <input name="name" required defaultValue={entry?.name} placeholder="e.g. Solar Auxilia Lasrifle Section" />
                </label>

                <div className="field-grid">
                  <div className="field">
                    <label htmlFor="entry-quantity">Quantity</label>
                    <div className="quantity-stepper">
                      <button type="button" aria-label="Subtract one" onClick={() => adjustQuantity(-1)}><Minus size={16} /></button>
                      <input id="entry-quantity" name="quantity" required pattern="[0-9]+|[?]" value={quantity}
                        onChange={event => setQuantity(event.target.value)} aria-describedby="quantity-help" />
                      <button type="button" aria-label="Add one" onClick={() => adjustQuantity(1)}><Plus size={16} /></button>
                    </div>
                    <small id="quantity-help">Use ? for unknown</small>
                  </div>
                  <label className="field">
                    <span>Hobby status</span>
                    <select name="hobbyStatus" defaultValue={entry?.hobbyStatus ?? "unassembled"}>
                      {hobbyStatuses.map((value) => <option key={value} value={value}>{hobbyStatusLabels[value]}</option>)}
                    </select>
                  </label>
                  <label className="field">
                    <span>Category</span>
                    <select name="category" value={category} onChange={(event) => setCategory(event.target.value as EntryCategory)}>
                      {entryCategories.map((value) => <option key={value} value={value}>{categoryLabels[value]}</option>)}
                    </select>
                  </label>
                  <label className="field">
                    <span>Ownership</span>
                    <select name="ownership" defaultValue={entry?.ownership ?? defaultOwnership}>
                      {ownershipStates.map((value) => <option key={value} value={value}>{ownershipLabels[value]}</option>)}
                    </select>
                  </label>
                  <CatalogField label="Game or system" options={systemOptions} value={classification.gameSystem} onChange={(value) => setClassification((current) => ({ ...current, gameSystem: value, faction: { text: "" } }))} />
                  <CatalogField label="Faction" options={factionOptions} value={classification.faction} onChange={(value) => setClassification((current) => ({ ...current, faction: value }))} />
                </div>
                <details>
                  <summary><Box size={17} />Model details<ChevronDown size={16} /></summary>
                  <div className="field-grid">
                    <CatalogField label="Company or maker" options={companies} value={classification.manufacturer} onChange={value => setClassification(current => ({ ...current, manufacturer: value }))} />
                    <div className="field">
                      <div className="field-label-row">
                        <label htmlFor="unit-strength">Unit Strength</label>
                        <span className="field-tooltip">
                          <button
                            type="button"
                            className="field-tooltip-trigger"
                            aria-label="About Unit Strength"
                            aria-describedby="unit-strength-tooltip"
                          >
                            <Info size={13} aria-hidden="true" />
                          </button>
                          <span id="unit-strength-tooltip" className="field-tooltip-bubble" role="tooltip">
                            General indication of level of effort involved, infantry=1, cavalry=2, etc.
                          </span>
                        </span>
                      </div>
                      <input id="unit-strength" name="unitScore" type="number" min="0" step="0.01" defaultValue={entry?.unitScore} />
                    </div>
                    <CatalogField label="Material" options={materialOptions} value={classification.material} onChange={(value) => setClassification((current) => ({ ...current, material: value }))} />
                    <label className="field"><span>Item type</span><input name="itemType" defaultValue={entry?.itemType} placeholder="e.g. Book, cards, battlemap" /></label>
                    <label className="field"><span>Loadout</span><input name="loadout" defaultValue={entry?.loadout} /></label>
                    {(collectionSections.miniatures.categories.includes(category) || boxedSet) && <div className="field field-wide">
                      <label htmlFor="entry-boxed-set">Boxed Set (optional)</label>
                      <input id="entry-boxed-set" name="boxedSet" value={boxedSet} onChange={(event) => setBoxedSet(event.target.value)} maxLength={500} placeholder="e.g. Leviathan, Age of Darkness" aria-describedby="boxed-set-help" />
                      <small id="boxed-set-help">Name the set these models came from. Leave blank for separately purchased models.</small>
                    </div>}
                  </div>
                </details>
                <details>
                  <summary><CalendarDays size={17} />Dates &amp; purchase<ChevronDown size={16} /></summary>
                  <div className="field-grid">
                    <label className="field">
                      <span>Acquired</span>
                      <input name="acquiredAt" type="date" defaultValue={entry?.acquiredAt} />
                    </label>
                    <label className="field">
                      <span>Painted</span>
                      <input name="paintedAt" type="date" defaultValue={entry?.paintedAt} />
                    </label>
                    <label className="field">
                      <span>MSRP allocation</span>
                      <input name="msrp" type="number" min="0" step="any" defaultValue={entry?.msrp} />
                    </label>
                    <label className="field">
                      <span>Paid allocation</span>
                      <input name="paid" type="number" min="0" step="any" defaultValue={entry?.paid} />
                    </label>
                    <label className="field">
                      <span>Seller</span>
                      <input name="seller" defaultValue={entry?.seller} />
                    </label>
                  </div>
                </details>
                <details>
                  <summary><NotebookPen size={17} />Storage &amp; notes<ChevronDown size={16} /></summary>
                  <div className="field-grid">
                    <label className="field field-wide">
                      <span>Storage</span>
                      <input name="storage" defaultValue={entry?.storage} />
                    </label>
                    <label className="field field-wide">
                      <span>Notes</span>
                      <textarea name="notes" rows={4} defaultValue={entry?.notes} />
                    </label>
                  </div>
                </details>
                {entry?.legacy && <p className="session-help">Source: {entry.legacy.workbook} · {entry.legacy.sheet}, row {entry.legacy.row}. Editing affects only this record.</p>}
              </div>
              <footer className="drawer-actions">
                <button type="button" className="button-secondary" disabled={saving} onClick={onClose}>Cancel</button>
                <button type="submit" className="button-primary" disabled={saving}>
                  {saving ? "Saving…" : entry ? "Save changes" : "Add record"}
                </button>
              </footer>
            </form>
          </motion.aside>
        </>
      )}
    </AnimatePresence>
  );
}

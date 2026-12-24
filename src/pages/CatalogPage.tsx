import { useLiveQuery } from "dexie-react-hooks";
import { AnimatePresence, motion } from "framer-motion";
import { Building2, Flag, Layers3, Link2, Link2Off, Palette, Pencil, Plus, Trash2, Waypoints } from "lucide-react";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { db, saveRecord, deleteRecords, getDataRevision } from "../db";
import { catalogFields, catalogKey } from "../../shared/catalog-links.mjs";
import type { CatalogItem, CatalogItemType } from "../types";

function sorted(items: CatalogItem[]) {
  return [...items].sort((left, right) => left.value.localeCompare(right.value));
}

function CatalogRow({
  item,
  active,
  onSelect,
  onRename,
  onDelete,
  onUnlink,
}: {
  item: CatalogItem;
  active?: boolean;
  onSelect?: () => void;
  onRename: () => void;
  onDelete: () => void;
  onUnlink?: () => void;
}) {
  return (
    <motion.li layout initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, height: 0 }}>
      <button type="button" className={`catalog-row-name${active ? " active" : ""}`} onClick={onSelect} disabled={!onSelect}>
        <span>{item.value}</span>
        {item.source === "user" && <small>Custom</small>}
      </button>
      <div className="catalog-row-actions">
        {onUnlink && <button type="button" onClick={onUnlink} aria-label={`Unlink ${item.value}`} title="Unlink"><Link2Off size={14} /></button>}
        <button type="button" onClick={onRename} aria-label={`Rename ${item.value}`} title="Rename"><Pencil size={14} /></button>
        <button type="button" onClick={onDelete} aria-label={`Delete ${item.value}`} title="Delete"><Trash2 size={14} /></button>
      </div>
    </motion.li>
  );
}

export function CatalogPage() {
  const items = useLiveQuery(() => db.customCatalog.toArray(), [], []);
  const paintCompanies = useLiveQuery(() => db.paintCompanies.toArray(), [], []);
  const paints = useLiveQuery(() => db.paints.toArray(), [], []);
  const entries = useLiveQuery(() => db.entries.toArray(), [], []);
  const recipes = useLiveQuery(() => db.paintRecipes.toArray(), [], []);
  const [companyId, setCompanyId] = useState("");
  const [systemId, setSystemId] = useState<string>();
  const [newCompany, setNewCompany] = useState("");
  const [newSystem, setNewSystem] = useState("");
  const [newFaction, setNewFaction] = useState("");
  const [newMaterial, setNewMaterial] = useState("");
  const [newPaintCompany, setNewPaintCompany] = useState("");
  const [message, setMessage] = useState<string>();

  const companies = useMemo(() => sorted(items.filter((item) => item.type === "manufacturer")), [items]);
  const allSystems = useMemo(() => sorted(items.filter((item) => item.type === "gameSystem")), [items]);
  const allFactions = useMemo(() => sorted(items.filter((item) => item.type === "faction")), [items]);
  const materials = useMemo(() => sorted(items.filter((item) => item.type === "material")), [items]);
  const selectedCompany = companies.find((item) => item.id === companyId);
  const linkedSystems = allSystems.filter((item) => (item.parentId ?? "") === companyId);
  const selectedSystem = linkedSystems.find((item) => item.id === systemId);
  const linkedFactions = allFactions.filter((item) => item.parentId === systemId);
  const companyById = new Map(companies.map((item) => [item.id, item]));
  const systemById = new Map(allSystems.map((item) => [item.id, item]));
  const unlinkedEntries = entries.filter((entry) => catalogFields.some((field) => entry[field] && !entry[`${field}Id`]));
  const unlinkedRecipes = recipes.filter((recipe) => recipe.factions.length > 0);

  useEffect(() => {
    if (companyId && !companies.some((item) => item.id === companyId)) setCompanyId("");
  }, [companies, companyId]);

  useEffect(() => {
    if (!linkedSystems.some((item) => item.id === systemId)) setSystemId(linkedSystems[0]?.id);
  }, [linkedSystems, systemId]);

  async function addItem(type: CatalogItemType, value: string, parentId?: string) {
    const cleanValue = value.trim();
    if (!cleanValue) return;
    if (items.some((item) => catalogKey(item) === catalogKey({ type, value: cleanValue, parentId }))) {
      setMessage(`${cleanValue} is already in the catalog.`);
      return;
    }
    const now = new Date().toISOString();
    const item: CatalogItem = { id: crypto.randomUUID(), type, value: cleanValue, parentId, source: "user", createdAt: now, updatedAt: now };
    await saveRecord("customCatalog", item);
    if (type === "manufacturer") setCompanyId(item.id);
    if (type === "gameSystem") setSystemId(item.id);
    setMessage(`${cleanValue} added.`);
  }

  async function renameItem(item: CatalogItem) {
    const revision = getDataRevision();
    const nextValue = window.prompt(`Rename “${item.value}”`, item.value)?.trim();
    if (!nextValue || nextValue === item.value) return;
    if (items.some((candidate) => candidate.id !== item.id && catalogKey(candidate) === catalogKey({ ...item, value: nextValue }))) {
      setMessage(`${nextValue} is already in the catalog.`);
      return;
    }
    const updated = { ...item, value: nextValue, source: "user" as const, updatedAt: new Date().toISOString() };
    await saveRecord("customCatalog", updated, revision);
    setMessage(`${item.value} renamed to ${nextValue}. Linked models and recipes now use the new name.`);
  }

  async function deleteItem(item: CatalogItem) {
    const revision = getDataRevision();
    const children = items.filter((child) => child.parentId === item.id).length;
    const models = entries.filter((entry) => entry[`${item.type}Id`] === item.id).length;
    const schemes = recipes.filter((recipe) => recipe.factionIds?.includes(item.id)).length;
    if (children || models || schemes) {
      setMessage(`Cannot remove ${item.value}: ${children} child values, ${models} models, and ${schemes} recipes still reference it. Reassign or unlink them first.`);
      return;
    }
    if (!window.confirm(`Remove the unused catalog value “${item.value}”?`)) return;
    await deleteRecords("customCatalog", [item.id], revision);
    setMessage(`${item.value} removed from the catalog.`);
  }

  async function linkItem(item: CatalogItem, parentId?: string) {
    const updated = { ...item, parentId, source: "user" as const, updatedAt: new Date().toISOString() };
    await saveRecord("customCatalog", updated);
    setMessage(parentId ? `${item.value} linked.` : `${item.value} is now unassigned.`);
  }

  function submit(event: FormEvent, action: () => Promise<void>) {
    event.preventDefault();
    run(action());
  }

  function run(action: Promise<void>) {
    void action.catch((error: unknown) => setMessage(error instanceof Error ? error.message : "The change could not be saved."));
  }

  async function addPaintCompany() {
    const name = newPaintCompany.trim();
    if (!name) return;
    if (paintCompanies.some((company) => company.name.toLowerCase() === name.toLowerCase())) {
      setMessage(`${name} is already in the paint catalog.`);
      return;
    }
    const now = new Date().toISOString();
    const company = { id: crypto.randomUUID(), name, source: "user" as const, createdAt: now, updatedAt: now };
    await saveRecord("paintCompanies", company);
    setNewPaintCompany("");
    setMessage(`${name} added to the paint catalog.`);
  }

  async function renamePaintCompany(id: string, currentName: string) {
    const name = window.prompt(`Rename “${currentName}”`, currentName)?.trim();
    if (!name || name === currentName) return;
    if (paintCompanies.some((company) => company.id !== id && company.name.toLowerCase() === name.toLowerCase())) {
      setMessage(`${name} is already in the paint catalog.`);
      return;
    }
    const current = paintCompanies.find((company) => company.id === id);
    if (!current) return;
    const updated = { ...current, name, source: "user" as const, updatedAt: new Date().toISOString() };
    await saveRecord("paintCompanies", updated);
    setMessage(`${currentName} renamed to ${name}. Linked paints were updated automatically.`);
  }

  async function deletePaintCompany(id: string, name: string) {
    const linkedPaints = paints.filter((paint) => paint.companyId === id).length;
    if (linkedPaints) {
      setMessage(`${name} cannot be removed while ${linkedPaints} paint${linkedPaints === 1 ? " is" : "s are"} linked to it.`);
      return;
    }
    if (!window.confirm(`Remove “${name}” from the paint catalog?`)) return;
    await deleteRecords("paintCompanies", [id]);
    setMessage(`${name} removed from the paint catalog.`);
  }

  return (
    <motion.section className="page catalog-page" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}>
      <header className="page-heading compact-page-heading">
        <span className="eyebrow">Account reference data</span>
        <h1>Catalog</h1>
        <p>Manage publishers, systems, and factions. Renames follow linked models and recipes; miniature makers remain independent of game publishers.</p>
      </header>

      {message && <button className="catalog-message" type="button" onClick={() => setMessage(undefined)}>{message}</button>}
      {(unlinkedEntries.length > 0 || unlinkedRecipes.length > 0) && <details className="message-strip"><summary>Review unlinked labels: {unlinkedEntries.length} collection records · {unlinkedRecipes.length} recipes</summary><p>Original text has been kept. Open the record or recipe and choose the intended catalog value to resolve it.</p><ul>{unlinkedEntries.map((entry) => <li key={entry.id}>{entry.name}: {catalogFields.filter((field) => entry[field] && !entry[`${field}Id`]).map((field) => `${field}: ${entry[field]}`).join("; ")}</li>)}{unlinkedRecipes.map((recipe) => <li key={recipe.id}>Recipe {recipe.name}: {recipe.factions.join(" · ")}</li>)}</ul></details>}

      <div className="catalog-flow" aria-label="Catalog relationship model">
        <span><Building2 size={16} /> Publisher</span><Waypoints size={16} /><span>System</span><Waypoints size={16} /><span><Flag size={16} /> Faction</span>
        <small>Material is shared across every system</small>
      </div>

      <div className="catalog-workbench">
        <section className="catalog-column">
          <header><span className="section-number">01</span><div><h2>Companies</h2><p>{companies.length} available</p></div><Building2 size={19} /></header>
          <ul className="catalog-list">
            <li><button className={`catalog-row-name${!companyId ? " active" : ""}`} type="button" onClick={() => setCompanyId("")}>Unassigned systems</button></li>
            <AnimatePresence initial={false}>
              {companies.map((item) => <CatalogRow key={item.id} item={item} active={item.id === companyId} onSelect={() => setCompanyId(item.id)} onRename={() => run(renameItem(item))} onDelete={() => run(deleteItem(item))} />)}
            </AnimatePresence>
          </ul>
          <form className="catalog-add" onSubmit={(event) => submit(event, async () => { await addItem("manufacturer", newCompany); setNewCompany(""); })}>
            <input value={newCompany} onChange={(event) => setNewCompany(event.target.value)} placeholder="Add company" aria-label="New company" />
            <button type="submit" aria-label="Add company"><Plus size={16} /></button>
          </form>
        </section>

        <section className="catalog-column">
          <header><span className="section-number">02</span><div><h2>Systems</h2><p>{selectedCompany ? `Published by ${selectedCompany.value}` : "No publisher assigned"}</p></div><Link2 size={19} /></header>
          <ul className="catalog-list">
            <AnimatePresence initial={false}>
              {linkedSystems.map((item) => <CatalogRow key={item.id} item={item} active={item.id === systemId} onSelect={() => setSystemId(item.id)} onRename={() => run(renameItem(item))} onDelete={() => run(deleteItem(item))} onUnlink={item.parentId ? () => run(linkItem(item)) : undefined} />)}
            </AnimatePresence>
            {!linkedSystems.length && <li className="catalog-empty">No systems linked yet.</li>}
          </ul>
          <label className="catalog-link-select">
            <span>Link or move an existing system</span>
            <select value="" disabled={!companyId} onChange={(event) => { const item = allSystems.find((candidate) => candidate.id === event.target.value); if (item) run(linkItem(item, companyId)); }}>
              <option value="">Choose a system…</option>
              {allSystems.filter((item) => item.parentId !== companyId).map((item) => <option key={item.id} value={item.id}>{item.value}{item.parentId ? ` — ${companyById.get(item.parentId)?.value ?? "linked"}` : " — unassigned"}</option>)}
            </select>
          </label>
          <form className="catalog-add" onSubmit={(event) => submit(event, async () => { await addItem("gameSystem", newSystem, companyId || undefined); setNewSystem(""); })}>
            <input value={newSystem} onChange={(event) => setNewSystem(event.target.value)} placeholder="Add system" aria-label="New system" />
            <button type="submit" aria-label="Add system"><Plus size={16} /></button>
          </form>
        </section>

        <section className="catalog-column">
          <header><span className="section-number">03</span><div><h2>Factions</h2><p>{selectedSystem ? `Linked to ${selectedSystem.value}` : "Select a system"}</p></div><Flag size={19} /></header>
          <ul className="catalog-list">
            <AnimatePresence initial={false}>
              {linkedFactions.map((item) => <CatalogRow key={item.id} item={item} onRename={() => run(renameItem(item))} onDelete={() => run(deleteItem(item))} onUnlink={() => run(linkItem(item))} />)}
            </AnimatePresence>
            {!linkedFactions.length && <li className="catalog-empty">No factions linked yet.</li>}
          </ul>
          <label className="catalog-link-select">
            <span>Link or move an existing faction</span>
            <select value="" disabled={!systemId} onChange={(event) => { const item = allFactions.find((candidate) => candidate.id === event.target.value); if (item) run(linkItem(item, systemId)); }}>
              <option value="">Choose a faction…</option>
              {allFactions.filter((item) => item.parentId !== systemId).map((item) => <option key={item.id} value={item.id}>{item.value}{item.parentId ? ` — ${systemById.get(item.parentId)?.value ?? "linked"}` : " — unassigned"}</option>)}
            </select>
          </label>
          <form className="catalog-add" onSubmit={(event) => submit(event, async () => { await addItem("faction", newFaction, systemId); setNewFaction(""); })}>
            <input value={newFaction} disabled={!systemId} onChange={(event) => setNewFaction(event.target.value)} placeholder="Add linked faction" aria-label="New faction" />
            <button type="submit" disabled={!systemId} aria-label="Add faction"><Plus size={16} /></button>
          </form>
        </section>
      </div>

      {allFactions.some((item) => !item.parentId) && <section className="catalog-materials">
        <header><div><h2>Unassigned factions</h2></div><p>Use the system's faction selector above to assign these to a game.</p><Flag size={20} /></header>
        <ul>{allFactions.filter((item) => !item.parentId).map((item) => <CatalogRow key={item.id} item={item} onRename={() => run(renameItem(item))} onDelete={() => run(deleteItem(item))} />)}</ul>
      </section>}

      <section className="catalog-materials">
        <header><div><span className="section-number">04</span><h2>Materials</h2></div><p>Shared choices available for every company and system.</p><Layers3 size={20} /></header>
        <ul>
          <AnimatePresence initial={false}>
            {materials.map((item) => <CatalogRow key={item.id} item={item} onRename={() => run(renameItem(item))} onDelete={() => run(deleteItem(item))} />)}
          </AnimatePresence>
        </ul>
        <form className="catalog-add material-add" onSubmit={(event) => submit(event, async () => { await addItem("material", newMaterial); setNewMaterial(""); })}>
          <input value={newMaterial} onChange={(event) => setNewMaterial(event.target.value)} placeholder="Add material" aria-label="New material" />
          <button type="submit" aria-label="Add material"><Plus size={16} /></button>
        </form>
      </section>

      <section className="catalog-materials paint-company-config">
        <header><div><span className="section-number">05</span><h2>Paint companies</h2></div><p>These brands drive the company choice in the Painting Log.</p><Palette size={20} /></header>
        <ul>
          <AnimatePresence initial={false}>
            {alphabeticalPaintCompanies(paintCompanies).map((company) => (
              <motion.li key={company.id} layout initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, height: 0 }}>
                <span className="catalog-row-name"><span>{company.name}</span>{company.source === "user" && <small>Custom</small>}</span>
                <div className="catalog-row-actions">
                  <button type="button" onClick={() => run(renamePaintCompany(company.id, company.name))} aria-label={`Rename ${company.name}`} title="Rename"><Pencil size={14} /></button>
                  <button type="button" onClick={() => run(deletePaintCompany(company.id, company.name))} aria-label={`Delete ${company.name}`} title="Delete"><Trash2 size={14} /></button>
                </div>
              </motion.li>
            ))}
          </AnimatePresence>
        </ul>
        <form className="catalog-add material-add" onSubmit={(event) => submit(event, addPaintCompany)}>
          <input value={newPaintCompany} onChange={(event) => setNewPaintCompany(event.target.value)} placeholder="Add paint company" aria-label="New paint company" />
          <button type="submit" aria-label="Add paint company"><Plus size={16} /></button>
        </form>
      </section>
    </motion.section>
  );
}

function alphabeticalPaintCompanies<T extends { name: string }>(companies: T[]) {
  return [...companies].sort((left, right) => left.name.localeCompare(right.name));
}

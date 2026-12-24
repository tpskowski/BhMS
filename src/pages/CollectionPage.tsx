import { useLiveQuery } from "dexie-react-hooks";
import { AnimatePresence, motion } from "framer-motion";
import { ArrowDown, ArrowDownUp, ArrowUp, Plus, Search, SlidersHorizontal, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  categoryLabels,
  hobbyStatusLabels,
  statusOrder,
} from "../catalog";
import { useSearchParams } from "react-router-dom";
import { Sheet } from "../components/Sheet";
import { EntryDrawer } from "../components/EntryDrawer";
import { CollectionStackRows } from "../components/CollectionStackRows";
import { SuppliesNavigation } from "../components/SuppliesNavigation";
import { collectionSections, isAccessoryEntry, isPaintingModel, type CollectionSection } from "../collection-sections";
import { stackEntries } from "../entry-stacks";
import { quantityForStats } from "../quantity";
import { db, saveRecord } from "../db";
import { entryCategories, type CollectionEntry, type HobbyStatus } from "../types";

interface CollectionPageProps {
  ownership: "owned" | "wishlist";
  section?: CollectionSection;
}

const number = new Intl.NumberFormat("en-US");
const sortOptions = {
  "name-asc": { field: "name", direction: 1, label: "Name A–Z" },
  "name-desc": { field: "name", direction: -1, label: "Name Z–A" },
  "gameSystem-asc": { field: "gameSystem", direction: 1, label: "System A–Z" },
  "gameSystem-desc": { field: "gameSystem", direction: -1, label: "System Z–A" },
  "quantity-asc": { field: "quantity", direction: 1, label: "Lowest quantity" },
  "quantity-desc": { field: "quantity", direction: -1, label: "Highest quantity" },
  "faction-asc": { field: "faction", direction: 1, label: "Faction A–Z" },
  "faction-desc": { field: "faction", direction: -1, label: "Faction Z–A" },
  "manufacturer-asc": { field: "manufacturer", direction: 1, label: "Manufacturer A–Z" },
  "manufacturer-desc": { field: "manufacturer", direction: -1, label: "Manufacturer Z–A" },
} as const;

export function CollectionPage({ ownership, section }: CollectionPageProps) {
  const records = useLiveQuery(
    () => ownership === "owned"
      ? db.entries.where("ownership").anyOf("owned", "preordered", "sold").toArray()
      : db.entries.where("ownership").equals("wishlist").toArray(),
    [ownership],
  );
  const allEntries = records ?? [];
  const sectionConfig = section ? collectionSections[section] : undefined;
  const entries = useMemo(() => sectionConfig ? allEntries.filter((entry) => sectionConfig.categories.includes(entry.category)) : allEntries, [allEntries, sectionConfig]);
  const [query, setQuery] = useState("");
  const [filters, setFilters] = useSearchParams();
  const system = filters.get("system");
  const status = ownership === "owned" ? statusOrder.find(value => value === filters.get("status")) : undefined;
  const category = (sectionConfig?.categories ?? entryCategories).find(value => value === filters.get("category"));
  const painting = section === "miniatures" && filters.get("scope") === "painting";
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [sheet, setSheet] = useState(false);
  const search = useRef<HTMLInputElement>(null);
  useEffect(() => {
    function focusSearch(event: KeyboardEvent) {
      if (event.key === "/" && !event.ctrlKey && !event.metaKey && !event.altKey &&
        !drawerOpen && !sheet && !(event.target instanceof HTMLElement && event.target.closest("input, textarea, select, [contenteditable]"))) {
        event.preventDefault();
        search.current?.focus();
      }
    }
    window.addEventListener("keydown", focusSearch);
    return () => window.removeEventListener("keydown", focusSearch);
  }, [sheet, drawerOpen]);
  const [sort, setSort] = useState<keyof typeof sortOptions>("name-asc");
  const [limit, setLimit] = useState(100);
  const [selected, setSelected] = useState<CollectionEntry>();
  const [error, setError] = useState<string>();
  const [stacked, setStacked] = useState(true);
  const showAccessories = section !== "books" || filters.get("accessories") !== "hide";

  const systems = useMemo(() => [...new Set(entries.map(entry => entry.gameSystem || ""))].sort(), [entries]);
  const filtered = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    return entries.filter((entry) => {
      const matchesQuery = !normalized || [entry.name, entry.gameSystem, entry.manufacturer, entry.faction, entry.notes, entry.itemType, entry.loadout, entry.boxedSet]
        .some((value) => value?.toLowerCase().includes(normalized));
      return matchesQuery
        && (section !== "books" || showAccessories || !isAccessoryEntry(entry))
        && (!painting || isPaintingModel(entry))
        && (system === null || (entry.gameSystem || "") === system)
        && (!status || entry.hobbyStatus === status)
        && (!category || entry.category === category);
    });
  }, [category, entries, query, status, system, section, showAccessories, painting]);

  const totalModels = filtered.reduce((sum, entry) => sum + quantityForStats(entry.quantity), 0);
  const stacks = useMemo(() => {
    const { field, direction } = sortOptions[sort];
    return stackEntries(filtered, stacked).sort((a, b) => {
      const byName = () => a.entry.name.localeCompare(b.entry.name);
      if (field === "quantity") {
        const unknown = Number(a.entry.quantity === "?") - Number(b.entry.quantity === "?");
        return unknown || direction * (a.quantity - b.quantity) || byName();
      }
      const left = a.entry[field]?.trim() ?? "";
      const right = b.entry[field]?.trim() ?? "";
      if (Boolean(left) !== Boolean(right)) return left ? -1 : 1;
      return direction * left.localeCompare(right, undefined, { sensitivity: "base", numeric: true }) || byName();
    });
  }, [filtered, stacked, sort]);
  const visibleStacks = stacks.slice(0, limit);
  const chips = [
    { field: "system", text: system === null ? null : system || "Unassigned" },
    { field: "status", text: status && hobbyStatusLabels[status] },
    { field: "category", text: category && categoryLabels[category] },
    { field: "accessories", text: showAccessories ? null : "Without accessories" },
    { field: "scope", text: painting ? "Owned & preordered" : null },
  ].filter(chip => chip.text);
  const activeFilters = chips.length;

  useEffect(() => setLimit(100), [query, system, status, category, painting, ownership, stacked, showAccessories, sort]);

  function addEntry() {
    setSelected(undefined);
    setDrawerOpen(true);
  }

  function editEntry(entry: CollectionEntry) {
    setSelected(entry);
    setDrawerOpen(true);
  }

  async function updateStatus(entry: CollectionEntry, hobbyStatus: HobbyStatus) {
    const update = {
      hobbyStatus,
      paintedAt: hobbyStatus === "painted" ? entry.paintedAt ?? new Date().toISOString().slice(0, 10) : entry.paintedAt,
      updatedAt: new Date().toISOString(),
    };
    try {
      setError(undefined);
      await saveRecord("entries", { ...entry, ...update });
    } catch (nextError) { setError(nextError instanceof Error ? nextError.message : "Status could not be saved."); }
  }

  function clearFilters() {
    setFilters({}, { replace: true });
  }

  function updateFilters(changes: Record<string, string | null>) {
    const next = new URLSearchParams(filters);
    for (const [key, value] of Object.entries(changes)) {
      if (value === null) next.delete(key);
      else next.set(key, value);
    }
    setFilters(next, { replace: true });
  }

  if (!records) return <p className="page muted" role="status">Loading collection…</p>;
  const pageTitle = ownership === "wishlist" ? "Wishlist" : sectionConfig?.title ?? "Collection";
  const sortChoices = Object.entries(sortOptions).map(([value, option]) => <option key={value} value={value}>{option.label}</option>);
  const systemChoices = <><option value="">All systems</option>{systems.map(name =>
    <option value={`s:${name}`} key={name}>{name || "Unassigned"}</option>)}</>;
  const statusChoices = <><option value="">All statuses</option>{statusOrder.map(value =>
    <option value={value} key={value}>{hobbyStatusLabels[value]}</option>)}</>;
  const currentSystem = system === null ? "" : `s:${system}`;
  function header(field: "name" | "gameSystem" | "faction" | "quantity", label: string) {
    const active = sortOptions[sort].field === field;
    const ascending = sortOptions[sort].direction === 1;
    const Icon = ascending ? ArrowUp : ArrowDown;
    return <th aria-sort={active ? ascending ? "ascending" : "descending" : undefined}>
      <button onClick={() => setSort(`${field}-${active && ascending ? "desc" : "asc"}`)}>{label}{active && <Icon size={14} />}</button>
    </th>;
  }

  return (
    <motion.section className="page collection-page" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
      <header className="workspace-heading">
        <h1>{pageTitle}</h1>
        <button type="button" className="button-primary" onClick={addEntry} aria-label="Add record"><Plus size={17} /><span>Add<span className="wide-label"> record</span></span></button>
      </header>
      {section === "supplies" && <SuppliesNavigation />}
      {error && <div role="alert" className="auth-error">{error}</div>}
      <div className="collection-toolbar">
        <label className="search-field">
          <Search size={18} aria-hidden="true" />
          <input ref={search} value={query} onChange={e => setQuery(e.target.value)} placeholder={`Search ${pageTitle.toLowerCase()}…`} aria-label="Search collection" aria-keyshortcuts="/" />
          {query ? <button type="button" onClick={() => setQuery("")} aria-label="Clear search"><X size={16} /></button> : <kbd>/</kbd>}
        </label>
        <select aria-label="Filter by system" value={currentSystem} onChange={e => updateFilters({ system: e.target.value ? e.target.value.slice(2) : null })}>
          {systemChoices}
        </select>
        {ownership !== "wishlist" && <select aria-label="Filter by status" value={status ?? ""} onChange={e => updateFilters({ status: e.target.value || null })}>
          {statusChoices}
        </select>}
        <button className="button-secondary" aria-haspopup="dialog" type="button" onClick={() => setSheet(true)}>
          <SlidersHorizontal size={16} />Filters{activeFilters ? ` · ${activeFilters}` : ""}
        </button>
      </div>
      {sheet && <Sheet title="Filter & sort" onClose={() => setSheet(false)}>
        <form className="collection-filters" onSubmit={event => {
          event.preventDefault();
          const data = new FormData(event.currentTarget);
          const game = String(data.get("system"));
          updateFilters({ system: game ? game.slice(2) : null, status: String(data.get("status") || "") || null, category: String(data.get("category")) || null });
          setSort(data.get("sort") as keyof typeof sortOptions);
          setSheet(false);
        }}>
          <label className="field">Game system<select name="system" defaultValue={currentSystem}>{systemChoices}</select></label>
          {ownership !== "wishlist" && <label className="field">Hobby status<select name="status" defaultValue={status ?? ""}>{statusChoices}</select></label>}
          <label className="field">Category<select name="category" defaultValue={category ?? ""}>
            <option value="">All categories</option>
            {Object.entries(categoryLabels).filter(([value]) => !sectionConfig || sectionConfig.categories.some(c => c === value)).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select></label>
          <label className="field">Sort by<select name="sort" defaultValue={sort}>{sortChoices}</select></label>
          <p>Matching records stack even when their dates differ. Expand a stack to edit each record separately.</p>
          <footer><button type="button" className="text-button" onClick={() => { setQuery(""); clearFilters(); setSort("name-asc"); setSheet(false); }}>Reset all</button>
            <button className="button-primary" type="submit">Show results</button></footer>
        </form>
      </Sheet>}
      {activeFilters > 0 && <div className="active-filters">
        {chips.map(({ field, text }) => <button key={field} aria-label={`Remove ${text} filter`} onClick={() => updateFilters({ [field]: null })}>{text}<X size={14} /></button>)}
        <button className="text-button" onClick={clearFilters}>Clear {activeFilters}</button>
      </div>}
      <div className="collection-summary">
        <span aria-live="polite" title={`${stacks.length} displayed ${stacks.length === 1 ? "row" : "rows"}`}>
          <b>{number.format(totalModels)}</b> {section === "miniatures" ? "model" : "item"}{totalModels === 1 ? "" : "s"} · {number.format(filtered.length)} {filtered.length === 1 ? "record" : "records"}
        </span>
        {section === "books" && <label className="stack-toggle"><input type="checkbox" checked={showAccessories} onChange={e => updateFilters({ accessories: e.target.checked ? null : "hide" })} />Show accessories</label>}
        <label className="stack-toggle" title="Group identical records even when their dates differ">
          <input type="checkbox" aria-label="Stack matching records" checked={stacked} onChange={e => setStacked(e.target.checked)} />Stack matches
        </label>
        <label className="sort-control"><ArrowDownUp size={17} />{sortOptions[sort].label}
          <select value={sort} onChange={e => setSort(e.target.value as keyof typeof sortOptions)} aria-label={`Sort ${pageTitle.toLowerCase()}`}>{sortChoices}</select>
        </label>
      </div>
      <div className="collection-table-wrap">
        <table className={`collection-table${ownership === "wishlist" ? " wishlist-table" : ""}`}>
          <thead><tr>{header("name", "Name")}{header("gameSystem", "System")}{header("faction", "Faction")}{ownership === "wishlist" && <th>#</th>}{header("quantity", ownership === "wishlist" ? "Models" : "Qty")}<th>Status</th><th aria-label="Actions" /></tr></thead>
          <tbody>
            <AnimatePresence initial={false}>
              {visibleStacks.map((stack) => <CollectionStackRows key={`${stacked}:${stack.id}`} stack={stack} wishlist={ownership === "wishlist"} onEdit={editEntry} onStatus={updateStatus} />)}
            </AnimatePresence>
          </tbody>
        </table>
        {!filtered.length && (
          <div className="table-empty">
            <p>{entries.length ? "No records match these filters." : `No ${pageTitle.toLowerCase()} records yet.`}</p>
            {entries.length ? <button className="text-button" onClick={() => { setQuery(""); clearFilters(); }}>Reset filters</button> : <button className="button-secondary" onClick={addEntry}><Plus size={16} /> Add the first one</button>}
          </div>
        )}
        {visibleStacks.length < stacks.length && (
          <div className="table-more">
            <span>Showing {visibleStacks.length.toLocaleString()} of {stacks.length.toLocaleString()} displayed rows</span>
            <button className="button-secondary" onClick={() => setLimit((value) => value + 100)}>Show 100 more</button>
          </div>
        )}
      </div>

      <EntryDrawer open={drawerOpen} entry={selected} defaultOwnership={ownership} defaultCategory={sectionConfig?.defaultCategory} onClose={() => setDrawerOpen(false)} />
    </motion.section>
  );
}

import { motion } from "framer-motion";
import { ArrowRight, ChevronRight, Database, PackageOpen, Plus, Search, X } from "lucide-react";
import { useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { hobbyStatusLabels } from "../catalog";
import { isPaintingModel } from "../collection-sections";
import { EntryDrawer } from "../components/EntryDrawer";
import { GameSystem, RecipePalette } from "../components/ModelDetails";
import { Sheet } from "../components/Sheet";
import { SessionDrawer } from "../components/PaintingSessions";
import { usePaintingData } from "../usePaintingData";
import { formatQuantity, quantityForStats } from "../quantity";
import type { CollectionEntry, HobbyStatus, PaintRecipe } from "../types";

const systemPreviewSize = 7;
const stages: HobbyStatus[] = ["painted", "prepainted", "wip", "primed", "assembled", "unassembled", "commissioned", "to-strip", "unknown"];
const number = new Intl.NumberFormat("en-US");
const shortDate = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" });

function summarize(entries: CollectionEntry[]) {
  const models = entries.filter(isPaintingModel);
  const byStatus = new Map<HobbyStatus, number>();
  const systems = new Map<string, SystemTotals>();
  let total = 0, finished = 0, unknown = 0;
  for (const model of models) {
    const count = quantityForStats(model.quantity);
    const painted = ["painted", "prepainted"].includes(model.hobbyStatus) ? count : 0;
    total += count;
    finished += painted;
    if (model.quantity === "?") unknown++;
    byStatus.set(model.hobbyStatus, (byStatus.get(model.hobbyStatus) ?? 0) + count);
    const name = model.gameSystem || "";
    const system = systems.get(name) ?? { total: 0, finished: 0 };
    system.total += count;
    system.finished += painted;
    systems.set(name, system);
  }
  return {
    models, total, finished, unknown, byStatus,
    progress: total ? Math.round(finished / total * 100) : 0,
    systems: [...systems].sort((a, b) => b[1].total - a[1].total || a[0].localeCompare(b[0])),
    bench: models.filter(m => m.hobbyStatus === "wip").sort((a,b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, 3),
    latest: models.filter(m => m.acquiredAt).sort((a, b) => b.acquiredAt!.localeCompare(a.acquiredAt!)).slice(0, 5),
  };
}

function collection(filters: Record<string, string> = {}) {
  return "/miniatures?" + new URLSearchParams({ scope: "painting", ...filters });
}

type SystemTotals = { total: number; finished: number };

function systemRow([name, system]: [string, SystemTotals]) {
  const percent = system.total ? system.finished / system.total * 100 : 0;
  return <Link key={name} className="rank-row" to={collection({ system: name })}>
    <GameSystem name={name} />
    <span className="rank-bar"><i style={{ width: `${percent}%` }} /></span>
    <span><b>{number.format(system.finished)}</b> / {number.format(system.total)}</span>
  </Link>;
}

function AllSystems({ systems, onClose }: { systems: [string, SystemTotals][]; onClose: () => void }) {
  const [query, setQuery] = useState("");
  const term = query.trim().toLowerCase();
  const matches = systems.filter(([name]) => (name || "Unassigned").toLowerCase().includes(term));
  return <Sheet title="All systems" onClose={onClose}>
    <label className="search-field">
      <Search size={17} />
      <input aria-label="Search systems" placeholder="Search systems…" value={query} onChange={event => setQuery(event.target.value)} />
      {query && <button aria-label="Clear search" type="button" onClick={() => setQuery("")}><X size={16} /></button>}
    </label>
    <div className="systems-heading">
      <span aria-live="polite">{matches.length} of {systems.length} systems</span><span>Painted / total</span>
    </div>
    <div className="systems-list">{matches.map(systemRow)}
      {!matches.length && <p className="overview-empty">No systems match your search.</p>}
    </div>
  </Sheet>;
}

export function OverviewPage() {
  const { entries, recipes, paints: paintList, companies: companyList, loading } = usePaintingData();
  const paints = useMemo(() => new Map(paintList.map(p => [p.id, p])), [paintList]);
  const companies = useMemo(() => new Map(companyList.map(c => [c.id, c.name])), [companyList]);
  const { models, total, finished, progress, unknown, byStatus, systems, bench, latest } = useMemo(() => summarize(entries), [entries]);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [selected, setSelected] = useState<CollectionEntry>();
  const [session, setSession] = useState(false);
  const [showSystems, setShowSystems] = useState(false);
  const navigate = useNavigate();
  function openEntry(entry?: CollectionEntry) {
    setSelected(entry);
    setDrawerOpen(true);
  }

  if (loading) return <p className="page muted" role="status">Loading overview…</p>;
  if (!entries.length) {
    return (
      <section className="page overview-page empty-overview">
        <div className="page-heading">
          <div>
            <span className="eyebrow">Your collection</span>
            <h1>Your index starts here.</h1>
            <p>Import the existing workbook or add the first record. Everything is saved to your private account.</p>
          </div>
        </div>
        <motion.div className="empty-ledger" initial={{ opacity: 0, y: 18 }} animate={{ opacity: 1, y: 0 }}>
          <PackageOpen size={36} strokeWidth={1.4} aria-hidden="true" />
          <div>
            <h2>No records yet</h2>
            <p>The spreadsheet importer recognizes Collection, Terrain, Accessories and Books, Board Games, Supplies, and Wishlist.</p>
          </div>
          <div className="button-row">
            <Link className="button-primary" to="/data"><Database size={17} /> Import file</Link>
            <button className="button-secondary" onClick={() => setDrawerOpen(true)}><Plus size={17} /> Add manually</button>
          </div>
        </motion.div>
        <EntryDrawer open={drawerOpen} defaultOwnership="owned" onClose={() => setDrawerOpen(false)} />
      </section>
    );
  }

  return <section className="page overview-page">
    <header className="workspace-heading">
      <h1>Overview</h1>
      <div className="button-row">
        <button className="button-secondary" onClick={() => openEntry()}><Plus size={17} />Add record</button>
        {models.length > 0 && <button className="button-primary" onClick={() => setSession(true)}><Plus size={17} />Log session</button>}
      </div>
    </header>
    {models.length === 0 ? <div className="painting-empty">
      <strong>No models to paint yet</strong>
      <span>Add a miniature, terrain piece or collectible to start tracking progress.</span>
      <button className="text-button" onClick={() => openEntry()}>Add a miniature</button>
    </div> : <>
      <section className="painting-progress" aria-label="Collection summary">
        <div className="block-title"><h2>Painting progress</h2><span>Miniatures, terrain &amp; collectibles · Owned &amp; preordered</span></div>
        <div className="progress-totals">
          <strong><b>{progress}%</b> painted</strong>
          <span><b>{number.format(finished)} of {number.format(total)}</b> {total === 1 ? "model" : "models"} · {number.format(total - finished)} remaining</span>
        </div>
        {total > 0 && <div className="stage-bar">
          {stages.map(status => {
            const count = byStatus.get(status);
            return count ? <Link key={status} className={`status-${status}`} style={{ flexGrow: count }}
              to={collection({ status })} tabIndex={-1} title={`${hobbyStatusLabels[status]} · ${number.format(count)}${count === 1 ? " model" : " models"}`} /> : null;
          })}
        </div>}
        <div className="stage-legend">
          {stages.filter(status => byStatus.has(status)).map(status => <Link key={status} className={`status-dot status-${status}`}
            to={collection({ status })}>{hobbyStatusLabels[status]} <b>{number.format(byStatus.get(status)!)}</b></Link>)}
        </div>
        {unknown > 0 && <p className="unknown-note">{unknown} {unknown === 1 ? "record has" : "records have"} unknown quantity and {unknown === 1 ? "is" : "are"} excluded from totals.</p>}
      </section>

      <div className="overview-grid">
        <section>
          <div className="block-title"><h2>On the bench</h2><Link to={collection({ status: "wip" })}>In progress <ArrowRight size={15} /></Link></div>
          {bench.map(model => {
            const recipe = recipes.filter((r: PaintRecipe) => r.modelIds.includes(model.id)).sort((a,b) => b.updatedAt.localeCompare(a.updatedAt))[0];
            const name = <span><strong>{model.name} <small>× {formatQuantity(model.quantity)}</small></strong>
              <small>{recipe?.name ?? model.gameSystem ?? "Edit record"}</small></span>;
            return recipe
              ? <Link key={model.id} className="bench-item" to={{ pathname: "/painting", search: new URLSearchParams({ recipe: recipe.id, model: model.id }).toString() }}>
                {name}<RecipePalette recipe={recipe} paints={paints} companies={companies} /><ChevronRight size={17} /></Link>
              : <button key={model.id} className="bench-item" onClick={() => openEntry(model)}>{name}<ChevronRight size={17} /></button>;
          })}
          {!bench.length && <p className="overview-empty">Set a model’s status to In progress to see it here.</p>}
        </section>
        <section>
          <div className="block-title"><h2>By system</h2><span>Painted / total</span></div>
          {systems.slice(0, systemPreviewSize).map(systemRow)}
          {systems.length > systemPreviewSize && <button className="text-button view-systems" type="button"
            aria-haspopup="dialog" onClick={() => setShowSystems(true)}>
            View all systems ({systems.length}) <ArrowRight size={15} />
          </button>}
          {showSystems && <AllSystems systems={systems} onClose={() => setShowSystems(false)} />}
        </section>
      </div>

      <section>
        <div className="block-title"><h2>Recent additions</h2><Link to={collection()}>Miniatures <ArrowRight size={15} /></Link></div>
        {latest.map(model => <button key={model.id} className="recent-row" onClick={() => openEntry(model)}>
          <time dateTime={model.acquiredAt}>{shortDate.format(new Date(`${model.acquiredAt}T12:00:00`))}</time>
          <strong>{model.name}</strong><GameSystem name={model.gameSystem} />
          <span>× {formatQuantity(model.quantity)}</span>
          <span className={`status-dot status-${model.hobbyStatus}`}>{hobbyStatusLabels[model.hobbyStatus]}</span><ChevronRight size={17} />
        </button>)}
        {!latest.length && <p className="overview-empty">Add acquisition dates to see recent additions.</p>}
      </section>
    </>}
    <EntryDrawer open={drawerOpen} entry={selected} defaultOwnership="owned" onClose={() => setDrawerOpen(false)} />
    {session && <SessionDrawer entries={entries} recipes={recipes} onClose={() => setSession(false)} onSaved={() => navigate("/sessions")} />}
  </section>;
}

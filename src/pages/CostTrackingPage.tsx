import { useLiveQuery } from "dexie-react-hooks";
import { useMemo, useState } from "react";
import { categoryLabels } from "../catalog";
import { db } from "../db";
import { costCurrency as money, costEntries, groupedCosts, spendingTimeline, summarizeCosts, type CostBar, type CostScope } from "../cost-tracking";
import type { CollectionEntry } from "../types";

const recordCount = (count: number) => `${count.toLocaleString()} ${count === 1 ? "record" : "records"}`;

function CostChart({ title, rows, note }: { title: string; rows: CostBar[]; note?: string }) {
  const max = Math.max(1, ...rows.map((row) => row.amount));
  return <section className="cost-chart" aria-label={title}>
    <header><h2>{title}</h2>{note && <p>{note}</p>}</header>
    {rows.length ? <ul className="cost-bars">{rows.map((row) => <li key={row.label}>
      <div><span>{row.label}</span><strong>{money.format(row.amount)}</strong></div>
      <span className="cost-bar-track" aria-hidden="true"><i style={{ width: `${row.amount / max * 100}%` }} /></span>
    </li>)}</ul> : <p className="cost-chart-empty">No recorded costs for this chart.</p>}
  </section>;
}

export function CostTrackingDashboard({ entries }: { entries: CollectionEntry[] }) {
  const [scope, setScope] = useState<CostScope>("current");
  const [year, setYear] = useState("all");
  const [category, setCategory] = useState("all");
  const years = useMemo(() => [...new Set(entries.filter((entry) => entry.ownership !== "wishlist" && entry.acquiredAt).map((entry) => entry.acquiredAt!.slice(0, 4)))].sort().reverse(), [entries]);
  const filtered = useMemo(() => costEntries(entries, { scope, year, category }), [entries, scope, year, category]);
  const summary = useMemo(() => summarizeCosts(filtered), [filtered]);
  const difference = summary.pairedMsrp - summary.pairedPaid;
  function reset() { setScope("current"); setYear("all"); setCategory("all"); }
  return <section className="page cost-tracking-page">
    <header className="page-heading compact-page-heading"><span className="eyebrow">Collection spending</span><h1>Cost Tracking</h1><p>Where your hobby spending goes.</p></header>
    <div className="cost-filters">
      <label className="filter-field"><select aria-label="Cost tracking scope" value={scope} onChange={(event) => setScope(event.target.value as CostScope)}><option value="current">Owned & preordered</option><option value="purchases">All purchases, including sold</option></select></label>
      <label className="filter-field"><select aria-label="Cost tracking year" value={year} onChange={(event) => setYear(event.target.value)}><option value="all">All years</option>{years.map((value) => <option key={value}>{value}</option>)}<option value="undated">No acquisition date</option></select></label>
      <label className="filter-field"><select aria-label="Cost tracking category" value={category} onChange={(event) => setCategory(event.target.value)}><option value="all">All categories</option>{Object.entries(categoryLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
      {(scope !== "current" || year !== "all" || category !== "all") && <button className="text-button" type="button" onClick={reset}>Reset filters</button>}
    </div>
    <p className="session-help cost-method">{recordCount(filtered.length)} in view. USD amounts are recorded allocations per record, counted once regardless of quantity. Wishlist is excluded. Dates use acquisition date.{scope === "purchases" && " Sold records retain their original purchase costs; sale proceeds are not recorded."}</p>
    <section className="metric-band cost-metrics" aria-label="Cost summary">
      <div><span>Recorded paid</span><strong>{money.format(summary.paid)}</strong><small>{recordCount(summary.paidCount)} with costs</small></div>
      <div><span>Recorded MSRP</span><strong>{money.format(summary.msrp)}</strong><small>{recordCount(summary.msrpCount)} with MSRP</small></div>
      <div><span>{difference >= 0 ? "Below MSRP" : "Above MSRP"}</span><strong>{summary.pairedCount ? money.format(Math.abs(difference)) : "—"}</strong><small>Only {recordCount(summary.pairedCount)} with both amounts</small></div>
      <div><span>Missing paid amount</span><strong>{summary.missingPaid.toLocaleString()}</strong><small>Excluded from spending charts</small></div>
    </section>
    {!filtered.length ? <div className="table-empty"><p>No purchase records match this view.</p><button type="button" className="button-secondary" onClick={reset}>Reset filters</button></div> : <>
      {!summary.paidCount && <p className="cost-notice">No paid amounts recorded yet. Open a record’s details and enter its Paid allocation to start tracking.</p>}
      <div className="cost-chart-grid">
        <CostChart title={year === "all" || year === "undated" ? "Spending by year" : "Spending by month"} rows={spendingTimeline(filtered, year)} note={summary.undatedCount ? `Undated paid amounts: ${money.format(summary.undatedPaid)} across ${recordCount(summary.undatedCount)}. Excluded here, included in other totals.` : "Based on acquisition dates. Select a year to see monthly totals."} />
        <CostChart title="Paid vs MSRP" rows={summary.pairedCount ? [{ label: "Paid", amount: summary.pairedPaid }, { label: "MSRP", amount: summary.pairedMsrp }] : []} note={`Comparing the same ${recordCount(summary.pairedCount)} with both amounts. MSRP is a recorded reference price, not a resale valuation.`} />
        <CostChart title="Spending by category" rows={groupedCosts(filtered, "category")} />
        <CostChart title="Spending by manufacturer" rows={groupedCosts(filtered, "manufacturer")} note="Largest eight groups, with the rest combined." />
        <CostChart title="Spending by system" rows={groupedCosts(filtered, "gameSystem")} note="Largest eight groups, with the rest combined." />
        <CostChart title="Spending by faction" rows={groupedCosts(filtered, "faction")} note="Largest eight groups, with the rest combined." />
      </div>
    </>}
  </section>;
}

export function CostTrackingPage() {
  const entries = useLiveQuery(() => db.entries.toArray(), [], []);
  return <CostTrackingDashboard entries={entries} />;
}

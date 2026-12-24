import { categoryLabels } from "./catalog";
import type { CollectionEntry } from "./types";

export type CostScope = "current" | "purchases";
export interface CostFilters { scope: CostScope; year: string; category: string }
export interface CostBar { label: string; amount: number }
export const costCurrency = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

export function costEntries(entries: CollectionEntry[], filters: CostFilters) {
  return entries.filter((entry) => (entry.ownership === "owned" || entry.ownership === "preordered" || (filters.scope === "purchases" && entry.ownership === "sold"))
    && (filters.category === "all" || entry.category === filters.category)
    && (filters.year === "all" || (filters.year === "undated" ? !entry.acquiredAt : entry.acquiredAt?.startsWith(`${filters.year}-`))));
}

export function summarizeCosts(entries: CollectionEntry[]) {
  const paid = entries.filter((entry) => entry.paid !== undefined);
  const msrp = entries.filter((entry) => entry.msrp !== undefined);
  const paired = paid.filter((entry) => entry.msrp !== undefined);
  const sum = (items: CollectionEntry[], key: "paid" | "msrp") => items.reduce((total, entry) => total + (entry[key] ?? 0), 0);
  return {
    paid: sum(paid, "paid"), msrp: sum(msrp, "msrp"), paidCount: paid.length, msrpCount: msrp.length,
    missingPaid: entries.length - paid.length, pairedCount: paired.length,
    pairedPaid: sum(paired, "paid"), pairedMsrp: sum(paired, "msrp"),
    undatedPaid: sum(paid.filter((entry) => !entry.acquiredAt), "paid"),
    undatedCount: paid.filter((entry) => !entry.acquiredAt).length,
  };
}

export function groupedCosts(entries: CollectionEntry[], field: "category" | "manufacturer" | "gameSystem" | "faction"): CostBar[] {
  const totals = new Map<string, number>();
  for (const entry of entries) {
    if (entry.paid === undefined) continue;
    const label = field === "category" ? categoryLabels[entry.category] : entry[field]?.trim() || "Unassigned";
    totals.set(label, (totals.get(label) ?? 0) + entry.paid);
  }
  const groups = [...totals].map(([label, amount]) => ({ label, amount })).sort((a, b) => b.amount - a.amount || a.label.localeCompare(b.label));
  if (groups.length <= 8) return groups;
  return [...groups.slice(0, 8), { label: `Other (${groups.length - 8} groups)`, amount: groups.slice(8).reduce((sum, group) => sum + group.amount, 0) }];
}

export function spendingTimeline(entries: CollectionEntry[], year: string): CostBar[] {
  const totals = new Map<string, number>();
  const monthly = year !== "all" && year !== "undated";
  if (monthly) for (let month = 1; month <= 12; month++) totals.set(`${year}-${String(month).padStart(2, "0")}`, 0);
  for (const entry of entries) {
    if (entry.paid === undefined || !entry.acquiredAt) continue;
    const bucket = entry.acquiredAt.slice(0, monthly ? 7 : 4);
    totals.set(bucket, (totals.get(bucket) ?? 0) + entry.paid);
  }
  return [...totals].sort(([a], [b]) => a.localeCompare(b)).map(([date, amount]) => ({
    label: monthly ? new Date(`${date}-01T12:00:00`).toLocaleDateString("en-US", { month: "short", year: "numeric" }) : date, amount,
  }));
}

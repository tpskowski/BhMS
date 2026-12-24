import type { CollectionEntry } from "./types";
import { quantityForStats } from "./quantity";

export interface EntryStack {
  id: string;
  entry: CollectionEntry;
  entries: CollectionEntry[];
  quantity: number;
  paid?: number;
  acquired: string;
  painted: string;
  latestAcquired?: string;
}

/** Exact business-field equality. Dates and provenance never change identity.
 * Quantity and monetary allocations are deliberately part of the key, not just
 * the name. New non-date fields automatically prevent unlike records stacking.
 */
export function entryStackKey(entry: CollectionEntry) {
  const excluded = new Set(["id", "createdAt", "updatedAt", "acquiredAt", "paintedAt", "legacy"]);
  const fields = Object.entries(entry).filter(([key, value]) => !excluded.has(key) && value !== undefined);
  // Source status can carry extra meaning (e.g. commissioned vs self-painted).
  // Retain that distinction even when both map to the same app progress state.
  if (entry.legacy?.status) fields.push(["sourceStatus", entry.legacy.status]);
  return JSON.stringify(fields.sort(([a], [b]) => a.localeCompare(b)));
}

export function stackDate(entries: CollectionEntry[], field: "acquiredAt" | "paintedAt") {
  const values = new Set(entries.map((entry) => entry[field] || ""));
  return values.size > 1 ? "Various" : [...values][0] || "—";
}

export function stackEntries(entries: CollectionEntry[], enabled = true): EntryStack[] {
  const groups = new Map<string, CollectionEntry[]>();
  for (const entry of entries) {
    const key = enabled ? entryStackKey(entry) : entry.id;
    const group = groups.get(key);
    if (group) group.push(entry);
    else groups.set(key, [entry]);
  }
  return [...groups.values()].map((members) => ({
    id: members[0].id, entry: members[0], entries: members,
    quantity: members.reduce((sum, entry) => sum + quantityForStats(entry.quantity), 0),
    paid: members[0].paid === undefined ? undefined : members.reduce((sum, entry) => sum + (entry.paid ?? 0), 0),
    acquired: stackDate(members, "acquiredAt"), painted: stackDate(members, "paintedAt"),
    latestAcquired: members.map((entry) => entry.acquiredAt).filter((date): date is string => !!date).sort().at(-1),
  }));
}

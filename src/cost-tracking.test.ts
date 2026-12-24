import { describe, expect, it } from "vitest";
import { costEntries, groupedCosts, spendingTimeline, summarizeCosts } from "./cost-tracking";
import type { CollectionEntry } from "./types";

const stamp = "2026-10-08T12:00:00.000Z";
const record = (id: string, values: Partial<CollectionEntry> = {}): CollectionEntry => ({ id, name: id, category: "miniature", ownership: "owned", quantity: 10, hobbyStatus: "primed", createdAt: stamp, updatedAt: stamp, ...values });

describe("cost tracking totals", () => {
  it("sums allocations once, distinguishes missing from zero, and compares only paired prices", () => {
    const summary = summarizeCosts([
      record("batch", { paid: 20.125, msrp: 30, acquiredAt: "2026-01-01" }),
      record("free", { paid: 0, msrp: 10 }),
      record("unknown quantity", { paid: 5.25, quantity: "?" }),
      record("unknown cost", { msrp: 100 }),
    ]);
    expect(summary).toEqual({ paid: 25.375, msrp: 140, paidCount: 3, msrpCount: 3, missingPaid: 1, pairedCount: 2, pairedPaid: 20.125, pairedMsrp: 40, undatedPaid: 5.25, undatedCount: 2 });
  });

  it("excludes wishlist and filters sold purchases, categories, and undated records explicitly", () => {
    const entries = [record("owned", { acquiredAt: "2026-01-01" }), record("preorder", { ownership: "preordered" }), record("sold", { ownership: "sold", category: "terrain", acquiredAt: "2025-02-01" }), record("wish", { ownership: "wishlist", paid: 999 })];
    expect(costEntries(entries, { scope: "current", category: "all", year: "all" }).map((entry) => entry.id)).toEqual(["owned", "preorder"]);
    expect(costEntries(entries, { scope: "purchases", category: "terrain", year: "2025" }).map((entry) => entry.id)).toEqual(["sold"]);
    expect(costEntries(entries, { scope: "purchases", category: "all", year: "undated" }).map((entry) => entry.id)).toEqual(["preorder"]);
  });

  it("keeps all group totals including Other and undated amounts without plotting unknown dates", () => {
    const entries = Array.from({ length: 10 }, (_, index) => record(`${index}`, { manufacturer: `Maker ${index}`, paid: index, acquiredAt: "2026-02-03" }));
    entries.push(record("undated", { paid: 5 }));
    const groups = groupedCosts(entries, "manufacturer");
    expect(groups).toHaveLength(9);
    expect(groups.at(-1)?.label).toBe("Other (3 groups)");
    expect(groups.reduce((sum, group) => sum + group.amount, 0)).toBe(50);
    expect(spendingTimeline(entries, "all")).toEqual([{ label: "2026", amount: 45 }]);
    const monthly = spendingTimeline(entries, "2026");
    expect(monthly).toHaveLength(12);
    expect(monthly[0]).toEqual({ label: "Jan 2026", amount: 0 });
    expect(monthly[1]).toEqual({ label: "Feb 2026", amount: 45 });
  });
});

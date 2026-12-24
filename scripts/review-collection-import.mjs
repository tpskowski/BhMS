// Read-only dry-run of the real app importer. No account/API/database writes.
// node scripts/review-collection-import.mjs /absolute/path/book.xlsx
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { basename } from "node:path";
import { deepStrictEqual } from "node:assert";
import { createServer } from "vite";

if (!process.argv[2]) throw new Error("Supply the workbook path to review.");
const server = await createServer({ server: { middlewareMode: true }, appType: "custom" });
try {
  const { parseWorkbook } = await server.ssrLoadModule("/src/spreadsheet.ts");
  const { reviewImport } = await server.ssrLoadModule("/src/importer.ts");
  const { stackEntries } = await server.ssrLoadModule("/src/entry-stacks.ts");
  const { quantityForStats } = await server.ssrLoadModule("/src/quantity.ts");
  const { migrateCatalogData, emptyData, parseBackup } = await server.ssrLoadModule("/shared/data-schema.mjs");
  const bytes = await readFile(process.argv[2]);
  const parsed = await parseWorkbook(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), basename(process.argv[2]));
  const reviewed = reviewImport(parsed.entries, []);
  const migrated = migrateCatalogData({ ...emptyData(), entries: reviewed.entries });
  const restored = parseBackup({ format: "quartermaster-backup", version: 3, exportedAt: new Date().toISOString(), ...migrated });
  const stacks = stackEntries(migrated.entries);
  deepStrictEqual(restored.entries, migrated.entries, "Backup round trip must preserve every entry field and duplicate ID");
  const totals = (entries) => ({ records: entries.length, unknownQuantities: entries.filter((entry) => entry.quantity === "?").length, quantity: entries.reduce((sum, entry) => sum + quantityForStats(entry.quantity), 0), unitStrength: entries.reduce((sum, entry) => sum + (entry.unitScore ?? 0), 0), paid: entries.reduce((sum, entry) => sum + (entry.paid ?? 0), 0) });
  const before = totals(reviewed.entries), after = totals(restored.entries);
  if (JSON.stringify(before) !== JSON.stringify(after)) throw new Error("Backup/migration changed totals");
  const report = {
    file: basename(process.argv[2]), sha256: createHash("sha256").update(bytes).digest("hex"),
    ...parsed.summary, validRecords: reviewed.entries.length, errors: reviewed.errors,
    identicalSourceRepeatsPreserved: reviewed.sourceDuplicateIds.length,
    reimportMatches: reviewImport(reviewed.entries, migrated.entries).duplicateIds.length,
    displayedRows: stacks.length, multiRecordStacks: stacks.filter((stack) => stack.entries.length > 1).length,
    variousAcquired: stacks.filter((stack) => stack.acquired === "Various").length,
    variousPainted: stacks.filter((stack) => stack.painted === "Various").length,
    totals: before, bySheetTotals: Object.fromEntries(Object.keys(parsed.summary.bySheet).map((sheet) => [sheet, totals(reviewed.entries.filter((entry) => entry.legacy?.sheet === sheet))])),
    sourceFields: { itemType: reviewed.entries.filter((entry) => entry.itemType).length, loadout: reviewed.entries.filter((entry) => entry.loadout).length },
    backupRoundTrip: "unchanged entry fields, totals and separate record count", committed: false,
  };
  console.log(JSON.stringify(report, null, 2));
} finally { await server.close(); }

import { db, importEntries, getDataRevision } from "./db";
import { parseRecord, validationMessage } from "../shared/data-schema.mjs";
import type { CollectionEntry, ImportSummary } from "./types";
import { parseFile } from "./importWorkerClient";

export interface PreparedImport {
  entries: CollectionEntry[];
  summary: ImportSummary;
  errors: string[];
  duplicateIds: string[];
  sourceDuplicateIds: string[];
  revision: number | undefined;
}

export function entryFingerprint(entry: CollectionEntry): string {
  const { id: _id, createdAt: _createdAt, updatedAt: _updatedAt, legacy: _legacy,
    manufacturerId: _manufacturerId, gameSystemId: _gameSystemId, factionId: _factionId, materialId: _materialId, ...fields } = parseRecord("entries", entry);
  return JSON.stringify(fields);
}

export function reviewImport(entries: CollectionEntry[], existing: CollectionEntry[]) {
  const existingCounts = new Map<string, number>();
  for (const entry of existing) {
    const fingerprint = entryFingerprint(entry);
    existingCounts.set(fingerprint, (existingCounts.get(fingerprint) ?? 0) + 1);
  }
  const sourceFingerprints = new Set<string>();
  const accepted: CollectionEntry[] = [];
  const duplicateIds: string[] = [];
  const sourceDuplicateIds: string[] = [];
  const errors: string[] = [];
  for (const entry of entries) {
    try {
      const clean = parseRecord("entries", entry);
      const fingerprint = entryFingerprint(clean);
      if (sourceFingerprints.has(fingerprint)) sourceDuplicateIds.push(clean.id);
      sourceFingerprints.add(fingerprint);
      const existingCount = existingCounts.get(fingerprint) ?? 0;
      if (existingCount > 0) {
        duplicateIds.push(clean.id);
        existingCounts.set(fingerprint, existingCount - 1);
      }
      accepted.push(clean);
    } catch (error) {
      errors.push(`${entry.legacy?.sheet ?? "Import"}, row ${entry.legacy?.row ?? "?"}: ${validationMessage(error)}`);
    }
  }
  return { entries: accepted, duplicateIds, sourceDuplicateIds, errors };
}

export async function prepareCollectionFile(file: File, signal?: AbortSignal): Promise<PreparedImport> {
  const revision = getDataRevision();
  const { entries, summary } = await parseFile(file, signal);
  signal?.throwIfAborted();
  const existing = await db.entries.toArray();
  signal?.throwIfAborted();
  return { ...reviewImport(entries, existing), summary, revision };
}

export async function commitCollectionImport(preview: PreparedImport, includeDuplicates = false): Promise<ImportSummary> {
  const duplicates = new Set(preview.duplicateIds);
  const entries = preview.entries.filter((entry) => includeDuplicates || !duplicates.has(entry.id));
  if (!entries.length) throw new Error("There are no new valid rows to import.");
  await importEntries(entries, preview.revision);
  const bySheet: Record<string, number> = {};
  for (const entry of entries) {
    const sheet = entry.legacy?.sheet ?? "Import";
    bySheet[sheet] = (bySheet[sheet] ?? 0) + 1;
  }
  return { imported: entries.length, skipped: preview.summary.skipped + preview.errors.length + (includeDuplicates ? 0 : duplicates.size),
    bySheet, warnings: [...preview.summary.warnings, ...preview.errors] };
}

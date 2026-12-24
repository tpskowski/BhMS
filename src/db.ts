import Dexie, { type EntityTable } from "dexie";
import { ApiError, dataApi, type SyncResult, type RemoteData } from "./api";
import { dataKinds, emptyData, parseBackup, parseChanges, parseData, parseRecord, type Changes, type DataKind, type DataRecords } from "../shared/data-schema.mjs";
import { createDefaultCatalog } from "./catalog";
import { createDefaultPaintCompanies } from "./painting";
import type { CatalogItem, CatalogItemType, CollectionEntry, Paint, PaintCompany, PaintRecipe, PaintingSession, LogPaintingSessionInput } from "./types";

const catalogTypes = new Set<CatalogItemType>(["manufacturer", "gameSystem", "faction", "material"]);

function normalizeCatalogItems(items: unknown[]): CatalogItem[] {
  const now = new Date().toISOString();
  return items.flatMap((value) => {
    if (!value || typeof value !== "object") return [];
    const candidate = value as Partial<CatalogItem>;
    if (!candidate.id || !candidate.value || !candidate.type || !catalogTypes.has(candidate.type)) return [];
    const createdAt = candidate.createdAt ?? now;
    return [{
      id: candidate.id,
      type: candidate.type,
      value: candidate.value.trim(),
      parentId: candidate.parentId,
      source: candidate.source === "builtin" ? "builtin" : "user",
      createdAt,
      updatedAt: candidate.updatedAt ?? createdAt,
    }];
  });
}

function mergeCatalogWithDefaults(items: unknown[]): CatalogItem[] {
  const normalized = normalizeCatalogItems(items);
  const keys = new Set(normalized.map((item) => `${item.type}:${item.value.toLowerCase()}`));
  const missingDefaults = createDefaultCatalog().filter((item) => !keys.has(`${item.type}:${item.value.toLowerCase()}`));
  return [...normalized, ...missingDefaults];
}

class QuartermasterDatabase extends Dexie {
  entries!: EntityTable<CollectionEntry, "id">;
  customCatalog!: EntityTable<CatalogItem, "id">;
  paintCompanies!: EntityTable<PaintCompany, "id">;
  paints!: EntityTable<Paint, "id">;
  paintRecipes!: EntityTable<PaintRecipe, "id">;
  paintingSessions!: EntityTable<PaintingSession, "id">;
  metadata!: EntityTable<{ id: string; revision: number; generation?: string }, "id">;

  constructor(name: string) {
    super(name);
    this.version(1).stores({
      entries:
        "id, name, category, ownership, hobbyStatus, manufacturer, gameSystem, faction, acquiredAt, paintedAt, updatedAt",
      customCatalog: "id, type, value, createdAt",
    });
    this.version(2).stores({
      entries:
        "id, name, category, ownership, hobbyStatus, manufacturer, gameSystem, faction, acquiredAt, paintedAt, updatedAt",
      customCatalog: "id, type, value, createdAt",
    }).upgrade(async (transaction) => {
      await transaction.table("entries").toCollection().modify((entry: Record<string, unknown>) => {
        delete entry.receiptUrl;
        if (entry.legacy && typeof entry.legacy === "object") {
          delete (entry.legacy as Record<string, unknown>).receipt;
        }
      });
    });
    this.version(3).stores({
      entries:
        "id, name, category, ownership, hobbyStatus, manufacturer, gameSystem, faction, acquiredAt, paintedAt, updatedAt",
      customCatalog: "id, type, parentId, [type+parentId], value, source, createdAt, updatedAt",
    }).upgrade(async (transaction) => {
      const table = transaction.table("customCatalog");
      const upgraded = mergeCatalogWithDefaults(await table.toArray());
      await table.clear();
      await table.bulkPut(upgraded);
    });
    this.version(4).stores({
      entries:
        "id, name, category, ownership, hobbyStatus, manufacturer, gameSystem, faction, acquiredAt, paintedAt, updatedAt",
      customCatalog: "id, type, parentId, [type+parentId], value, source, createdAt, updatedAt",
      paintCompanies: "id, name, source, updatedAt",
      paints: "id, companyId, name, stock, paintType, updatedAt, [companyId+name]",
      paintRecipes: "id, name, updatedAt, *modelIds, *factions",
    }).upgrade(async (transaction) => {
      await transaction.table("paintCompanies").bulkPut(createDefaultPaintCompanies());
    });
    this.version(5).stores({ metadata: "id" });
    this.version(6).stores({ paintingSessions: "id, date, updatedAt, *modelIds" });
    this.version(7).stores({
      entries: "id, name, category, ownership, hobbyStatus, manufacturer, gameSystem, faction, acquiredAt, paintedAt, updatedAt, manufacturerId, gameSystemId, factionId, materialId",
      paintRecipes: "id, name, updatedAt, *modelIds, *factions, *factionIds",
    });
  }
}

// Never open or mutate the legacy, unscoped "quartermaster" database automatically.
// One document keeps one account binding so in-flight handlers cannot target a new cache.
export let db: QuartermasterDatabase;
let selectedAccount: string | undefined;
export function selectAccountCache(accountId: string) {
  if (selectedAccount && selectedAccount !== accountId) throw new Error("Reload to switch account caches.");
  if (!selectedAccount) {
    selectedAccount = accountId;
    db = new QuartermasterDatabase(`quartermaster-account-${accountId}`);
  }
}

export function closeAccountCache() {
  db?.close();
}

function withoutReceiptFields(entry: CollectionEntry): CollectionEntry {
  const { receiptUrl: _receiptUrl, ...cleanEntry } = entry as CollectionEntry & { receiptUrl?: unknown };
  if (!cleanEntry.legacy) return cleanEntry;
  const { receipt: _receipt, ...cleanLegacy } = cleanEntry.legacy as CollectionEntry["legacy"] & { receipt?: unknown };
  return { ...cleanEntry, legacy: cleanLegacy };
}

export async function saveEntry(
  input: Omit<CollectionEntry, "id" | "createdAt" | "updatedAt"> & { id?: string },
  revision = getDataRevision(),
): Promise<string> {
  const now = new Date().toISOString();
  const existing = input.id ? await db.entries.get(input.id) : undefined;
  const entry: CollectionEntry = parseRecord("entries", { ...input, id: input.id ?? crypto.randomUUID(), createdAt: existing?.createdAt ?? now, updatedAt: now });
  await importEntries([entry], revision);
  return entry.id;
}

export function createBackup(): Promise<Blob> {
  // Keep exports independent of open editors and avoid parsing all images
  // into JS strings just to serialize them again for a download.
  return dataApi.exportBackup();
}

export async function restoreBackup(payload: unknown, revision = getDataRevision()): Promise<void> {
  const data = parseBackup(payload);
  await writeAndCache(() => dataApi.replaceAll(data, revision!, cacheGeneration), revision);
}

let cacheRevision: number | undefined;
let cacheGeneration: string | undefined;
let writing = false;
let writeBlocked: string | undefined;
export function getDataRevision() { return cacheRevision; }

async function storeResult(snapshot: SyncResult, initialLoad = false) {
  if (!Number.isSafeInteger(snapshot.revision) || snapshot.revision < 0 || typeof snapshot.initialized !== "boolean") throw new Error("Invalid server data version.");
  const delta = "changes" in snapshot;
  const data = delta ? parseChanges(snapshot.changes) : { upsert: parseData(snapshot) };
  if (!initialLoad && (cacheRevision === undefined || snapshot.revision !== cacheRevision + 1)) throw new Error("Unexpected server revision.");
  await db.transaction("rw", [...dataKinds.map((kind) => db.table(kind)), db.metadata], async () => {
    const current = await db.metadata.get("server");
    if (delta && (!snapshot.generation || current?.generation !== snapshot.generation ||
        current.revision !== snapshot.baseRevision || snapshot.revision < snapshot.baseRevision ||
        (!initialLoad && (cacheRevision !== snapshot.baseRevision || cacheGeneration !== snapshot.generation)))) {
      throw new Error("Cannot apply changes to this cache version.");
    }
    if (current && current.generation === snapshot.generation && current.revision > snapshot.revision) throw new Error("Another tab loaded newer data. Reload to continue.");
    for (const kind of dataKinds) {
      const removed = data.delete?.[kind];
      const saved = data.upsert?.[kind];
      if (!delta) await db.table(kind).clear();
      if (removed?.length) await db.table(kind).bulkDelete(removed);
      if (saved?.length) await db.table(kind).bulkPut(saved);
    }
    await db.metadata.put({ id: "server", revision: snapshot.revision, generation: snapshot.generation });
  });
  cacheRevision = snapshot.revision;
  cacheGeneration = snapshot.generation;
}

async function writeAndCache(action: () => Promise<SyncResult>, revision: number | undefined) {
  if (writeBlocked) throw new Error(writeBlocked);
  if (writing) throw new Error("A save is already in progress. Wait for it to finish.");
  if (revision === undefined) throw new Error("Reload to load the account before saving.");
  writing = true;
  let saved = false;
  let sent = false;
  try {
    const current = await db.metadata.get("server");
    if (current?.revision !== revision || cacheRevision !== revision || current.generation !== cacheGeneration) {
      throw new ApiError("This browser has newer data than the editor you are saving. Copy unsaved work, then reload and try again.", 409);
    }
    sent = true;
    const snapshot = await action();
    saved = true;
    await storeResult(snapshot);
  } catch (error) {
    if (saved) {
      writeBlocked = "Saved on the server, but this browser could not refresh its cache. Reload before making further changes.";
      throw new Error(writeBlocked);
    }
    if (!(error instanceof ApiError) || error.status === 408 || error.status >= 500) {
      writeBlocked = sent
        ? "Could not confirm whether the server saved this change. Reload to check before trying again."
        : "This browser's cache could not be read. Nothing was sent to the server. Reload before trying again.";
      throw new Error(writeBlocked);
    }
    throw error;
  } finally { writing = false; }
}

export async function changeRecords(changes: Changes, revision = getDataRevision()) {
  await writeAndCache(() => dataApi.patch(changes, revision!, cacheGeneration), revision);
}

export async function logSession(input: LogPaintingSessionInput, revision = getDataRevision()) {
  await writeAndCache(() => dataApi.logSession(input, revision!, cacheGeneration), revision);
}

export async function saveRecord<K extends DataKind>(kind: K, record: DataRecords[K][number], revision = getDataRevision()) {
  const clean = parseRecord(kind, record);
  await changeRecords({ upsert: { [kind]: [clean] } }, revision);
}

export async function deleteRecords(kind: DataKind, ids: string[], revision = getDataRevision()) {
  await changeRecords({ delete: { [kind]: ids } }, revision);
}

export async function importEntries(entries: CollectionEntry[], revision = getDataRevision()) {
  // The server resolves text imports and learns missing catalog values atomically.
  await changeRecords({ upsert: { entries: entries.map(withoutReceiptFields) } }, revision);
}

function defaultData(): RemoteData {
  return { ...emptyData(), customCatalog: createDefaultCatalog(), paintCompanies: createDefaultPaintCompanies() };
}

export async function resetAccountData(revision = getDataRevision()) {
  await writeAndCache(() => dataApi.replaceAll(defaultData(), revision!, cacheGeneration), revision);
}

export async function hydrateFromServer() {
  const cached = await db.metadata.get("server");
  let remote = cached?.generation ? await dataApi.sync(cached.revision, cached.generation) : await dataApi.getAll();
  if (!remote.initialized) {
    try { remote = await dataApi.initialize(defaultData(), remote.revision, remote.generation); }
    catch (error) {
      if (!(error instanceof ApiError) || error.status !== 409) throw error;
      remote = await dataApi.getAll();
    }
  }
  try { await storeResult(remote, true); }
  catch (error) {
    if (!("changes" in remote)) throw error;
    // A different tab advanced IndexedDB during the request. Never replay a write.
    await storeResult(await dataApi.getAll(), true);
  }
  writeBlocked = undefined;
}

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { IDBFactory, IDBKeyRange } from "fake-indexeddb";
import { emptyData } from "../shared/data-schema.mjs";
import type { DataSnapshot } from "./api";
import type { CollectionEntry, PaintingSession } from "./types";

const stamp = "2026-09-26T12:00:00.000Z";
const model: CollectionEntry = { id: "model", name: "Trooper", category: "miniature", ownership: "owned", hobbyStatus: "primed", quantity: 1, createdAt: stamp, updatedAt: stamp };
const snapshot = (revision = 0, entries: CollectionEntry[] = []): DataSnapshot => ({ ...emptyData(), entries, revision, initialized: true });
const response = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status });
function exported(entries: CollectionEntry[], paintingSessions: PaintingSession[] = []) {
  return Response.json({ format: "quartermaster-backup", version: 3, exportedAt: stamp, ...emptyData(), entries, paintingSessions });
}
let cache: typeof import("./db");
let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(async () => {
  vi.resetModules();
  vi.stubGlobal("indexedDB", new IDBFactory());
  vi.stubGlobal("IDBKeyRange", IDBKeyRange);
  fetchMock = vi.fn().mockResolvedValue(response(snapshot()));
  vi.stubGlobal("fetch", fetchMock);
  const api = await import("./api");
  api.bindAccount("account-a");
  cache = await import("./db");
  cache.selectAccountCache("account-a");
  await cache.hydrateFromServer();
  fetchMock.mockReset();
});
afterEach(async () => {
  vi.restoreAllMocks();
  // This is the in-memory test factory, never the user's browser storage.
  await cache.db.delete();
  vi.unstubAllGlobals();
});

describe("account cache and save reliability", () => {
  it("commits source duplicates as separate IDs and preserves them in account backup", async () => {
    const { parseCanonicalRows } = await import("./spreadsheet");
    const { reviewImport, commitCollectionImport } = await import("./importer");
    const parsed = parseCanonicalRows([["Name", "Quantity", "Acquired", "Type"], ["Trooper", 2, "2025-01-01", "Infantry"], ["Trooper", 2, "2025-01-01", "Infantry"]], "duplicates.csv", "CSV");
    const reviewed = reviewImport(parsed.entries, []);
    expect(new Set(reviewed.entries.map((entry) => entry.id)).size).toBe(2);
    fetchMock.mockResolvedValue(response(snapshot(1, reviewed.entries)));
    const summary = await commitCollectionImport({ ...reviewed, summary: parsed.summary, revision: 0 });
    expect(summary).toMatchObject({ imported: 2, skipped: 0 });
    expect(fetchMock).toHaveBeenCalledOnce();
    const request = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(JSON.stringify(request)).toContain(reviewed.entries[0].id);
    expect(JSON.stringify(request)).toContain(reviewed.entries[1].id);
    expect(await cache.db.entries.count()).toBe(2);
    fetchMock.mockResolvedValue(exported(reviewed.entries));
    expect(JSON.parse(await (await cache.createBackup()).text()).entries).toEqual(reviewed.entries);
  });

  it("uses an account-specific name and cannot switch caches inside a running document", () => {
    expect(cache.db.name).toBe("quartermaster-account-account-a");
    const original = cache.db;
    cache.selectAccountCache("account-a");
    expect(cache.db).toBe(original);
    expect(() => cache.selectAccountCache("account-b")).toThrow(/Reload/);
    expect(cache.db).toBe(original);
  });

  it("hydrates exact empty data without resurrecting deleted defaults", async () => {
    expect(await cache.db.customCatalog.count()).toBe(0);
    expect(await cache.db.paintCompanies.count()).toBe(0);
    expect(cache.getDataRevision()).toBe(0);
  });

  it("upgrades a version-6 account cache and hydrates stable catalog IDs", async () => {
    const name = cache.db.name;
    await cache.db.delete();
    const Dexie = (await import("dexie")).default;
    const old = new Dexie(name);
    old.version(6).stores({ entries: "id", customCatalog: "id", paintCompanies: "id", paints: "id", paintRecipes: "id", paintingSessions: "id", metadata: "id" });
    await old.table("entries").put(model);
    await old.table("metadata").put({ id: "server", revision: 5 });
    old.close();
    await cache.db.open();
    expect(cache.db.verno).toBe(7);
    expect(await cache.db.entries.get(model.id)).toEqual(model);
    const maker = { id: "maker", type: "manufacturer" as const, value: "Renamed maker", source: "user" as const, createdAt: stamp, updatedAt: stamp };
    const linked = { ...model, manufacturerId: maker.id, manufacturer: maker.value };
    fetchMock.mockResolvedValue(response({ ...snapshot(6, [linked]), customCatalog: [maker] }));
    await cache.hydrateFromServer();
    expect(await cache.db.entries.where("manufacturerId").equals(maker.id).toArray()).toEqual([linked]);
    expect(cache.getDataRevision()).toBe(6);
  });

  it("updates the cache only after the server confirms a save", async () => {
    let finish!: (value: Response) => void;
    fetchMock.mockImplementation(() => new Promise<Response>((resolve) => { finish = resolve; }));
    const pending = cache.saveRecord("entries", model);
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledOnce());
    expect(await cache.db.entries.count()).toBe(0);
    finish(response(snapshot(1, [model])));
    await pending;
    expect(await cache.db.entries.toArray()).toEqual([model]);
    expect(cache.getDataRevision()).toBe(1);
  });

  it("keeps the old cache and version when the server rejects a save", async () => {
    fetchMock.mockResolvedValue(response({ code: "REVISION_CONFLICT", error: "Account changed. Reload." }, 409));
    await expect(cache.saveRecord("entries", model)).rejects.toThrow("Account changed");
    expect(await cache.db.entries.count()).toBe(0);
    expect(cache.getDataRevision()).toBe(0);
  });

  it("does not allow a stale editor to adopt a newer successful save's version", async () => {
    fetchMock.mockResolvedValue(response(snapshot(1, [model])));
    await cache.saveRecord("entries", model, 0);
    fetchMock.mockClear();
    await expect(cache.saveRecord("entries", { ...model, name: "Stale edit" }, 0)).rejects.toThrow(/editor/);
    expect(fetchMock).not.toHaveBeenCalled();
    expect((await cache.db.entries.get(model.id))?.name).toBe("Trooper");
  });

  it("validates a restore before sending it and never mutates the old cache on failure", async () => {
    const invalid = { format: "quartermaster-backup", version: 1, exportedAt: stamp, ...emptyData(), entries: [{ ...model, quantity: -1 }] };
    await expect(cache.restoreBackup(invalid)).rejects.toThrow();
    expect(fetchMock).not.toHaveBeenCalled();
    fetchMock.mockResolvedValue(response({ error: "Invalid replacement" }, 400));
    await expect(cache.restoreBackup({ ...invalid, entries: [model] })).rejects.toThrow("Invalid replacement");
    expect(await cache.db.entries.count()).toBe(0);
    expect(cache.getDataRevision()).toBe(0);
  });

  it("exports a fresh server snapshot without advancing open editors", async () => {
    fetchMock.mockResolvedValue(exported([model]));
    const backup = JSON.parse(await (await cache.createBackup()).text());
    expect(fetchMock.mock.calls[0][0]).toBe("/api/data/export");
    expect(fetchMock.mock.calls[0][1].headers["X-Quartermaster-Account"]).toBe("account-a");
    expect(backup.entries).toEqual([model]);
    expect(backup).not.toHaveProperty("revision");
    expect(cache.getDataRevision()).toBe(0);
    expect(await cache.db.entries.count()).toBe(0);
  });

  it("caches and exports server-confirmed painting sessions and restores their links", async () => {
    const session: PaintingSession = { id: "session", title: "Highlights", date: "2026-09-26", modelIds: [model.id], createdAt: stamp, updatedAt: stamp };
    const saved = { ...snapshot(1, [model]), paintingSessions: [session] };
    fetchMock.mockResolvedValue(response(saved));
    await cache.logSession({ id: session.id, title: session.title, date: session.date, modelIds: session.modelIds }, 0);
    expect(fetchMock.mock.calls[0][0]).toBe("/api/painting-sessions");
    expect(fetchMock.mock.calls[0][1].headers["If-Match"]).toBe('"0"');
    expect(await cache.db.paintingSessions.toArray()).toEqual([session]);
    expect(await cache.db.entries.toArray()).toEqual([model]);
    fetchMock.mockResolvedValue(exported([model], [session]));
    const backup = JSON.parse(await (await cache.createBackup()).text());
    expect(backup.version).toBe(3);
    expect(backup.paintingSessions).toEqual([session]);
    fetchMock.mockResolvedValue(response({ ...saved, revision: 2 }));
    await cache.restoreBackup(backup, 1);
    expect(await cache.db.paintingSessions.where("modelIds").equals(model.id).toArray()).toEqual([session]);
  });

  it("leaves model status and history unchanged when a session save is rejected", async () => {
    fetchMock.mockResolvedValue(response(snapshot(1, [model])));
    await cache.hydrateFromServer();
    fetchMock.mockResolvedValue(response({ error: "Session is invalid" }, 400));
    await expect(cache.logSession({ id: "session", title: "Test", date: "2026-09-26", modelIds: [model.id], hobbyStatus: "painted" }, 1)).rejects.toThrow("Session is invalid");
    expect(await cache.db.entries.toArray()).toEqual([model]);
    expect(await cache.db.paintingSessions.count()).toBe(0);
    expect(cache.getDataRevision()).toBe(1);
  });

  it("distinguishes an acknowledged server save from a cache-refresh failure", async () => {
    fetchMock.mockResolvedValue(response(snapshot(1, [model])));
    const failure = vi.spyOn(cache.db, "transaction").mockRejectedValueOnce(new Error("Storage full"));
    await expect(cache.saveRecord("entries", model)).rejects.toThrow("Saved on the server");
    failure.mockRestore();
    expect(await cache.db.entries.count()).toBe(0);
    fetchMock.mockClear();
    await expect(cache.saveRecord("entries", model)).rejects.toThrow(/Reload/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("blocks blind retries after an uncertain network result", async () => {
    fetchMock.mockRejectedValueOnce(new TypeError("Connection lost"));
    await expect(cache.saveRecord("entries", model)).rejects.toThrow("Could not confirm");
    fetchMock.mockClear();
    await expect(cache.saveRecord("entries", model)).rejects.toThrow(/Reload/);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(await cache.db.entries.count()).toBe(0);
  });

  it("sends text imports for server-side catalog resolution in one request", async () => {
    const imported = { ...model, manufacturer: "Third-party sculptor", gameSystem: "Any game", faction: "Faction" };
    fetchMock.mockResolvedValue(response(snapshot(1, [imported])));
    await cache.importEntries([imported]);
    expect(fetchMock).toHaveBeenCalledOnce();
    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(body.upsert.entries).toEqual([imported]);
    expect(body.upsert).not.toHaveProperty("customCatalog");
    expect(fetchMock.mock.calls[0][1].headers["X-Quartermaster-Data-Schema"]).toBe("3");
  });
});

describe("incremental synchronization", () => {
  const generation = "fixture-generation";
  const delta = (baseRevision: number, changes: unknown) =>
    response({ generation, baseRevision, revision: baseRevision + 1, initialized: true, changes });

  it("updates only affected keys, then fetches missed changes by revision", async () => {
    const other = { ...model, id: "other" };
    fetchMock.mockResolvedValueOnce(response({ ...snapshot(1, [model, other]), generation }));
    await cache.hydrateFromServer();
    const clear = vi.spyOn(cache.db.entries, "clear");
    const changed = { ...model, quantity: "?" as const };
    fetchMock.mockResolvedValueOnce(delta(1, { upsert: { entries: [changed] } }));
    await cache.saveRecord("entries", changed);
    expect(fetchMock.mock.calls.at(-1)?.[1].headers["X-Quartermaster-Generation"]).toBe(generation);
    expect(await cache.db.entries.get("other")).toEqual(other);
    fetchMock.mockResolvedValueOnce(delta(2, { delete: { entries: ["other"] } }));
    await cache.hydrateFromServer();
    expect(fetchMock.mock.calls.at(-1)?.[0]).toBe("/api/data?since=2&generation=fixture-generation");
    expect(await cache.db.entries.toArray()).toEqual([changed]);
    expect(clear).not.toHaveBeenCalled();
    expect(cache.getDataRevision()).toBe(3);
  });

  it("refuses a response based on a different cache and recovers by snapshot", async () => {
    fetchMock.mockResolvedValueOnce(response({ ...snapshot(1, [model]), generation }));
    await cache.hydrateFromServer();
    fetchMock.mockResolvedValueOnce(delta(0, { delete: { entries: [model.id] } }))
      .mockResolvedValueOnce(response({ ...snapshot(0), generation: "restored" }));
    await cache.hydrateFromServer();
    expect(await cache.db.entries.count()).toBe(0);
    expect(cache.getDataRevision()).toBe(0);
    fetchMock.mockResolvedValueOnce(delta(0, { upsert: { entries: [model] } }));
    await expect(cache.saveRecord("entries", model)).rejects.toThrow(/Saved on the server/);
    expect(await cache.db.entries.count()).toBe(0);
  });
});

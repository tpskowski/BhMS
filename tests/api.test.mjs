// Exercise the original browser data contract against the release process.
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { afterEach, describe, expect, it } from "vitest";
import { emptyData, parseBackup, parseData } from "../shared/data-schema.mjs";

const running = [];
const stamp = "2026-09-26T12:00:00.000Z";
const baseRecord = (id) => ({ id, createdAt: stamp, updatedAt: stamp });
const entry = (id = "model-1") => ({ ...baseRecord(id), name: "Test miniature", category: "miniature", ownership: "owned", quantity: 1, hobbyStatus: "primed" });
const company = { ...baseRecord("company-1"), name: "Test paints", source: "user" };
const paint = { ...baseRecord("paint-1"), companyId: company.id, name: "Red", stock: "reference", quantity: 0 };
const recipe = { ...baseRecord("recipe-1"), name: "Red armour", steps: [{ id: "step-1", area: "Armour", technique: "Basecoat", paintId: paint.id }], modelIds: ["model-1"], factions: [], factionIds: [] };

afterEach(async () => {
  for (const { server, dir } of running.splice(0)) {
    if (server.pid && server.exitCode === null && server.signalCode === null) {
      const stopped = once(server, "exit");
      server.kill();
      await stopped;
    }
    await rm(dir, { recursive: true, force: true, maxRetries: 3 });
  }
});

async function serverAccount() {
  const listener = createServer();
  listener.listen(0, "127.0.0.1");
  await once(listener, "listening");
  const { port } = listener.address();
  await new Promise(resolve => listener.close(resolve));
  const dir = await mkdtemp(join(tmpdir(), "qm-http-"));
  const binary = resolve("target/release", process.platform === "win32" ? "bhms.exe" : "bhms");
  const env = { ...process.env, PORT: String(port), HOST: "127.0.0.1", QM_ENV: "development",
    DATA_DIR: dir, BACKUP_DIR: join(dir, "backups"), SETUP_TOKEN: "" };
  delete env.TRUSTED_PROXY_IP;
  const server = spawn(binary, [], { env, windowsHide: true, stdio: "ignore" });
  running.push({ server, dir });
  await once(server, "spawn");
  const url = `http://127.0.0.1:${port}`;
  for (let attempt = 0; ; attempt++) {
    if (attempt === 100 || server.exitCode !== null) throw new Error("BhMS startup failed");
    if (await fetch(url + "/readyz").then(r => r.ok, () => false)) break;
    await delay(30);
  }
  const headers = { Origin: url, "X-Quartermaster-Data-Schema": "3", "Content-Type": "application/json" };
  async function signIn(route, credentials) {
    const login = await fetch(url + "/api/auth/" + route, { method: "POST", headers, body: JSON.stringify(credentials) });
    expect(login.ok).toBe(true);
    const { user } = await login.json();
    const cookie = login.headers.get("set-cookie").split(";")[0];
    return async function request(path = "/api/data", method = "GET", body, revision, overrides = {}) {
      const response = await fetch(url + path, {
        method, headers: { ...headers, Cookie: cookie, "X-Quartermaster-Account": user.id,
          ...(revision !== undefined ? { "If-Match": `"${revision}"` } : {}), ...overrides },
        body: JSON.stringify(body),
      });
      return { status: response.status, body: await response.json() };
    };
  }
  const request = await signIn("setup", { username: "admin", password: "dummy testing passphrase" });
  async function seedMember(upsert) {
    const credentials = { username: "other", password: "test member passphrase" };
    expect((await request("/api/users", "POST", credentials)).status).toBe(201);
    const member = await signIn("login", credentials);
    expect((await member("/api/data", "PATCH", { upsert }, 0)).status).toBe(200);
  }
  return { request, seedMember };
}

describe("versioned account data", () => {
  it("persists and clears optional boxed set labels through the API", async () => {
    const { request } = await serverAccount();
    const miniature = { ...entry(), boxedSet: "Leviathan" };
    const saved = await request("/api/data", "PATCH", { upsert: { entries: [miniature] } }, 0);
    expect(saved.status).toBe(200);
    expect((await request()).body.entries[0].boxedSet).toBe("Leviathan");
    const cleared = await request("/api/data", "PATCH", { upsert: { entries: [{ ...miniature, boxedSet: undefined }] } }, 1);
    expect(cleared.status).toBe(200);
    expect((await request()).body.entries[0].boxedSet).toBeUndefined();
  });
  it("keeps recipe images private and preserves them through edits and backup restore", async () => {
    const { request } = await serverAccount();
    const image = { dataUrl: "data:image/jpeg;base64,/9j/2Q==", alt: "Red tank armour" };
    const illustrated = { ...recipe, modelIds: [], steps: [], image };
    const saved = await request("/api/data", "PATCH", { upsert: { paintRecipes: [illustrated] } }, 0);
    expect(saved.status).toBe(200);
    expect(saved.body.paintRecipes[0].image).toEqual(image);
    const other = await serverAccount();
    expect((await other.request()).body.paintRecipes).toEqual([]);
    const restored = parseBackup({ format: "quartermaster-backup", version: 3, exportedAt: stamp, ...saved.body });
    expect((await request("/api/data", "PUT", restored, 1)).status).toBe(200);
    expect((await request()).body.paintRecipes[0].image).toEqual(image);
    const removed = await request("/api/data", "PATCH", { upsert: { paintRecipes: [{ ...illustrated, image: undefined }] } }, 2);
    expect(removed.body.paintRecipes[0].image).toBeUndefined();
  });

  it("rejects external, active, malformed and oversized recipe images before saving", async () => {
    const { request } = await serverAccount();
    for (const dataUrl of ["https://example.com/photo.jpg", "data:image/svg+xml;base64,PHN2Zz4=", "data:image/jpeg;base64,not-an-image", "data:image/jpeg;base64,aGVsbG8=", `data:image/jpeg;base64,/9j/${"AAAA".repeat(180000)}/9k=`]) {
      const rejected = await request("/api/data", "PATCH", { upsert: { paintRecipes: [{ ...recipe, modelIds: [], steps: [], image: { dataUrl, alt: "Example" } }] } }, 0);
      expect(rejected.status).toBe(400);
    }
    expect((await request()).body.paintRecipes).toEqual([]);
  });

  it("preserves optional recipe section tags through API saves and backup restore", async () => {
    const { request } = await serverAccount();
    const tagged = { ...recipe, modelIds: [], steps: [
      { id: "one", area: "", section: "Red Armour", technique: "Prime", notes: "Black primer" },
      { id: "two", area: "Detail", technique: "Layer" },
    ] };
    const saved = await request("/api/data", "PATCH", { upsert: { paintRecipes: [tagged] } }, 0);
    expect(saved.status).toBe(200);
    expect(saved.body.paintRecipes[0].steps).toEqual(tagged.steps);
    const snapshot = (await request()).body;
    const restored = parseBackup({ format: "quartermaster-backup", version: 3, exportedAt: stamp, ...snapshot });
    expect((await request("/api/data", "PUT", restored, 1)).status).toBe(200);
    expect((await request()).body.paintRecipes[0].steps).toEqual(tagged.steps);
  });

  it("persists unknown collection quantities through saves, reads and backup restore", async () => {
    const { request } = await serverAccount();
    const records = [{ ...entry("unknown"), quantity: "?" }, { ...entry("zero"), quantity: 0 }];
    const saved = await request("/api/data", "PATCH", { upsert: { entries: records } }, 0);
    expect(saved.status).toBe(200);
    const data = (await request()).body;
    expect(data.entries).toEqual(records);
    const restored = parseBackup({ format: "quartermaster-backup", version: 3, exportedAt: stamp, ...data });
    expect((await request("/api/data", "PUT", restored, 1)).status).toBe(200);
    expect((await request()).body.entries).toEqual(records);
    // Paint-stock quantities remain numeric; this option is for collection records.
    expect(() => parseData({ ...emptyData(), paintCompanies: [company], paints: [{ ...paint, quantity: "?" }] })).toThrow();
  });

  it("requires a version, rejects stale edits and clears, and preserves the winning save", async () => {
    const { request } = await serverAccount();
    expect((await request()).body).toMatchObject({ revision: 0, initialized: false });
    expect((await request("/api/data", "DELETE")).status).toBe(428);
    const results = await Promise.all(["first", "second"].map((id) => request(`/api/data/entries/${id}`, "PUT", entry(id), 0)));
    expect(results.map((result) => result.status).sort()).toEqual([200, 409]);
    expect((await request("/api/data", "DELETE", undefined, 0)).status).toBe(409);
    const saved = (await request()).body;
    expect(saved.revision).toBe(1);
    expect(saved.entries).toHaveLength(1);
    expect(saved.initialized).toBe(true);
  });

  it("rolls back a batch when any record is invalid", async () => {
    const { request } = await serverAccount();
    const before = (await request()).body;
    const result = await request("/api/data", "PATCH", { upsert: { entries: [entry(), { ...entry("bad"), quantity: -1 }], paintCompanies: [company] } }, 0);
    expect(result.status).toBe(400);
    expect(result.body.error).toContain("quantity");
    expect((await request()).body).toEqual(before);
  });

  it("validates the whole replacement before removing existing data", async () => {
    const { request } = await serverAccount();
    const first = await request("/api/data", "PUT", { ...emptyData(), entries: [entry()] }, 0);
    expect(first.status).toBe(200);
    for (const invalid of [
      { entries: [] },
      { ...emptyData(), entries: [{ ...entry(), hobbyStatus: "invalid" }] },
      { ...emptyData(), entries: [{ ...entry(), acquiredAt: "2026-02-30" }] },
      { ...emptyData(), entries: [entry(), entry()] },
      { ...emptyData(), paints: [paint] },
    ]) {
      expect((await request("/api/data", "PUT", invalid, 1)).status).toBe(400);
      expect((await request()).body).toEqual(first.body);
    }
  });

  it("saves related records atomically and prevents dangling links on deletion", async () => {
    const { request } = await serverAccount();
    const result = await request("/api/data", "PATCH", { upsert: { entries: [entry()], paintCompanies: [company], paints: [paint], paintRecipes: [recipe] } }, 0);
    expect(result.status).toBe(200);
    expect(result.body.paintRecipes).toEqual([recipe]);
    for (const path of ["paints/paint-1", "paintCompanies/company-1", "entries/model-1"]) {
      expect((await request(`/api/data/${path}`, "DELETE", undefined, 1)).status).toBe(400);
      expect((await request()).body).toEqual(result.body);
    }
    const removed = await request("/api/data", "PATCH", { delete: { paints: [paint.id], paintRecipes: [recipe.id] } }, 1);
    expect(removed.status).toBe(200);
    expect(removed.body.paints).toEqual([]);
    expect(removed.body.paintRecipes).toEqual([]);
  });

  it("rejects a reference that exists only in another account", async () => {
    const { request, seedMember } = await serverAccount();
    await seedMember({ paintCompanies: [company] });
    expect((await request("/api/data", "PATCH", { upsert: { paints: [paint] } }, 0)).status).toBe(400);
    expect((await request()).body.paints).toEqual([]);
  });

  it("seeds only once and preserves an intentionally empty account", async () => {
    const { request } = await serverAccount();
    expect((await request("/api/data/initialize", "POST", { ...emptyData(), paintCompanies: [company] }, 0)).status).toBe(200);
    const cleared = await request("/api/data", "DELETE", undefined, 1);
    expect(cleared.status).toBe(200);
    expect(cleared.body).toMatchObject({ ...emptyData(), revision: 2, initialized: true });
    expect((await request("/api/data/initialize", "POST", { ...emptyData(), paintCompanies: [company] }, 2)).status).toBe(400);
    expect((await request()).body).toEqual(cleared.body);
  });

  it("keeps deleted defaults deleted and enforces catalog parent types", async () => {
    const { request } = await serverAccount();
    const parent = { ...baseRecord("make"), type: "manufacturer", value: "Make", source: "builtin" };
    const system = { ...baseRecord("system"), type: "gameSystem", value: "Game", source: "user", parentId: parent.id };
    const start = await request("/api/data", "PUT", { ...emptyData(), customCatalog: [parent, system] }, 0);
    expect(start.status).toBe(200);
    expect((await request("/api/data/customCatalog/make", "DELETE", undefined, 1)).status).toBe(400);
    const removed = await request("/api/data", "PATCH", { delete: { customCatalog: [parent.id, system.id] } }, 1);
    expect(removed.status).toBe(200);
    expect((await request()).body.customCatalog).toEqual([]);
  });
});

describe("stable catalog identities", () => {
  const item = (id, type, value, parentId) => ({ ...baseRecord(id), type, value, source: "user", ...(parentId ? { parentId } : {}) });
  const catalog = [item("publisher", "manufacturer", "Publisher"), item("maker", "manufacturer", "Third-party maker"),
    item("game-a", "gameSystem", "Game A", "publisher"), item("game-b", "gameSystem", "Game B"),
    item("faction-a", "faction", "Guard", "game-a"), item("faction-b", "faction", "Guard", "game-b"), item("resin", "material", "Resin")];
  const original = { ...entry(), manufacturer: "Third-party maker", gameSystem: "Game A", faction: "Guard", material: "Resin" };
  const data = () => ({ ...emptyData(), customCatalog: catalog, entries: [original] });

  it("renames linked models and recipe identities atomically and blocks dangling deletions", async () => {
    const { request } = await serverAccount();
    const seed = { ...data(), paintCompanies: [company], paints: [paint], paintRecipes: [{ ...recipe, factionIds: ["faction-a"] }] };
    expect((await request("/api/data", "PUT", seed, 0)).status).toBe(200);
    const renamed = await request("/api/data", "PATCH", { upsert: { customCatalog: catalog.map((value) => ({ ...value, value: `Renamed ${value.value}` })) } }, 1);
    expect(renamed.status).toBe(200);
    expect(renamed.body.entries[0]).toMatchObject({ manufacturer: "Renamed Third-party maker", manufacturerId: "maker", gameSystem: "Renamed Game A", gameSystemId: "game-a", faction: "Renamed Guard", factionId: "faction-a", material: "Renamed Resin", materialId: "resin" });
    expect(renamed.body.paintRecipes[0].factionIds).toEqual(["faction-a"]);
    for (const id of ["maker", "game-a", "faction-a", "resin"]) {
      expect((await request(`/api/data/customCatalog/${id}`, "DELETE", undefined, 2)).status).toBe(400);
      expect((await request()).body).toEqual(renamed.body);
    }
  });

  it("rejects wrong-type, cross-account, and mismatched system references", async () => {
    const { request, seedMember } = await serverAccount();
    const before = await request("/api/data", "PUT", data(), 0);
    await seedMember({ customCatalog: [item("other-id", "manufacturer", "Foreign")] });
    for (const patch of [{ manufacturerId: "game-a" }, { manufacturerId: "other-id" }, { gameSystemId: "game-b" }]) {
      expect((await request("/api/data", "PATCH", { upsert: { entries: [{ ...before.body.entries[0], ...patch }] } }, 1)).status).toBe(400);
      expect((await request()).body).toEqual(before.body);
    }
    expect((await request("/api/data", "PATCH", { upsert: { customCatalog: [{ ...catalog[4], parentId: "game-b" }] } }, 1)).status).toBe(400);
  });

  it("allows same-name factions in different systems but rejects same-scope collisions", async () => {
    const { request } = await serverAccount();
    expect((await request("/api/data", "PUT", data(), 0)).status).toBe(200);
    expect((await request("/api/data", "PATCH", { upsert: { customCatalog: [item("same", "faction", "guard", "game-a")] } }, 1)).status).toBe(400);
    expect((await request("/api/data", "PATCH", { upsert: { customCatalog: [item("global", "faction", "Guard")] } }, 1)).status).toBe(200);
  });

  it("resolves text imports on the server without making a sculptor the publisher", async () => {
    const { request } = await serverAccount();
    const result = await request("/api/data", "PATCH", { upsert: { entries: [original, { ...original, id: "second", gameSystem: "Game B" }] } }, 0);
    expect(result.status).toBe(200);
    expect(result.body.entries[0].manufacturerId).toBe(result.body.entries[1].manufacturerId);
    expect(result.body.entries[0].factionId).not.toBe(result.body.entries[1].factionId);
    expect(result.body.customCatalog.filter((value) => value.type === "gameSystem").every((value) => !value.parentId)).toBe(true);
  });

  it("rejects writes from old bundles before they can discard new identity links", async () => {
    const { request } = await serverAccount();
    const before = (await request()).body;
    expect((await request("/api/data", "PUT", data(), 0, { "X-Quartermaster-Data-Schema": "2" })).status).toBe(409);
    expect((await request()).body).toEqual(before);
  });
});

describe("painting sessions", () => {
  const command = { id: "session-1", title: "Armour highlights", date: "2026-09-25", durationMinutes: 45, notes: "Two thin coats", modelIds: ["model-1"], recipeId: recipe.id };
  async function seededAccount() {
    const account = await serverAccount();
    expect((await account.request("/api/data", "PUT", { ...emptyData(), entries: [entry(), entry("model-2"), entry("untouched")], paintCompanies: [company], paints: [paint], paintRecipes: [recipe] }, 0)).status).toBe(200);
    return account;
  }

  it("captures reference-only paint details without implicitly changing model status", async () => {
    const { request } = await seededAccount();
    const result = await request("/api/painting-sessions", "POST", command, 1);
    expect(result.status).toBe(200);
    expect(result.body.revision).toBe(2);
    expect(result.body.entries.find((model) => model.id === "model-1")).toEqual(entry());
    expect(result.body.paintingSessions[0]).toMatchObject({ title: command.title, durationMinutes: 45, date: command.date, modelIds: command.modelIds,
      recipeSnapshot: { recipeId: recipe.id, name: recipe.name, steps: [{ area: "Armour", technique: "Basecoat", paint: { id: paint.id, name: "Red", companyName: company.name } }] } });
    expect(result.body.paintingSessions[0]).not.toHaveProperty("statusApplied");
    expect((await request()).body).toEqual(result.body);
  });

  it("saves an explicit status change for all selected models in the same commit", async () => {
    const { request } = await seededAccount();
    const result = await request("/api/painting-sessions", "POST", { ...command, modelIds: ["model-1", "model-2"], hobbyStatus: "painted" }, 1);
    expect(result.status).toBe(200);
    expect(result.body.paintingSessions[0].statusApplied).toBe("painted");
    for (const id of command.modelIds.concat("model-2")) expect(result.body.entries.find((model) => model.id === id)).toMatchObject({ hobbyStatus: "painted", paintedAt: command.date });
    expect(result.body.entries.find((model) => model.id === "untouched")).toEqual(entry("untouched"));
    const removed = await request("/api/data/paintingSessions/session-1", "DELETE", undefined, 2);
    expect(removed.status).toBe(200);
    expect(removed.body.entries).toEqual(result.body.entries);
  });

  it("rejects invalid sessions atomically, including broken links and injected snapshots", async () => {
    const { request } = await seededAccount();
    const before = (await request()).body;
    for (const patch of [{ date: "2026-02-30" }, { durationMinutes: 0 }, { durationMinutes: 1.5 }, { durationMinutes: 1441 }, { title: " " },
      { modelIds: [] }, { modelIds: ["model-1", "model-1"] }, { modelIds: ["model-1", "missing"] }, { recipeId: "missing" }, { recipeSnapshot: {} }]) {
      const result = await request("/api/painting-sessions", "POST", { ...command, hobbyStatus: "painted", ...patch }, 1);
      expect(result.status).toBe(400);
      expect((await request()).body).toEqual(before);
    }
  });

  it("requires a current revision and does not log duplicates on retry", async () => {
    const { request } = await seededAccount();
    expect((await request("/api/painting-sessions", "POST", command)).status).toBe(428);
    expect((await request("/api/painting-sessions", "POST", command, 0)).status).toBe(409);
    expect((await request("/api/painting-sessions", "POST", command, 1)).status).toBe(200);
    expect((await request("/api/painting-sessions", "POST", command, 1)).status).toBe(409);
    expect((await request("/api/painting-sessions", "POST", command, 2)).status).toBe(400);
    expect((await request()).body.paintingSessions).toHaveLength(1);
  });

  it("preserves history through recipe/paint edits, deletion, and a v2 backup restore", async () => {
    const { request } = await seededAccount();
    const logged = await request("/api/painting-sessions", "POST", command, 1);
    const original = logged.body.paintingSessions;
    const edited = await request("/api/data", "PATCH", { upsert: { paintRecipes: [{ ...recipe, name: "New scheme", steps: [] }], paints: [{ ...paint, name: "Blue" }], paintCompanies: [{ ...company, name: "Renamed company" }] } }, 2);
    expect(edited.status).toBe(200);
    expect(edited.body.paintingSessions).toEqual(original);
    const deleted = await request("/api/data", "PATCH", { delete: { paintRecipes: [recipe.id], paints: [paint.id], paintCompanies: [company.id] } }, 3);
    expect(deleted.status).toBe(200);
    expect(deleted.body.paintingSessions).toEqual(original);
    expect((await request("/api/data/entries/model-1", "DELETE", undefined, 4)).status).toBe(400);
    const backup = parseBackup(JSON.parse(JSON.stringify({ ...deleted.body, format: "quartermaster-backup", version: 2, exportedAt: stamp })));
    const restored = await request("/api/data", "PUT", backup, 4);
    expect(restored.status).toBe(200);
    expect(restored.body.paintingSessions).toEqual(original);
    const updatedSession = { ...original[0], title: "Corrected title", notes: "More notes" };
    const updated = await request("/api/data", "PATCH", { upsert: { paintingSessions: [updatedSession] } }, 5);
    expect(updated.status).toBe(200);
    expect(updated.body.paintingSessions[0].recipeSnapshot).toEqual(original[0].recipeSnapshot);
    expect(updated.body.entries).toEqual(restored.body.entries);
  });

  it("does not use models or recipes from another account", async () => {
    const { request, seedMember } = await seededAccount();
    await seedMember({
      entries: [entry("other-model")],
      paintRecipes: [{ ...recipe, id: "other-recipe", modelIds: ["other-model"], steps: [{ id: "step", area: "Armour", technique: "Basecoat" }] }]
    });
    expect((await request("/api/painting-sessions", "POST", { ...command, modelIds: ["other-model"] }, 1)).status).toBe(400);
    expect((await request("/api/painting-sessions", "POST", { ...command, recipeId: "other-recipe" }, 1)).status).toBe(400);
    expect((await request()).body.paintingSessions).toEqual([]);
  });
});

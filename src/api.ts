import type { LogPaintingSessionInput } from "./types";
import type { Changes, DataRecords } from "../shared/data-schema.mjs";

export interface AccountUser {
  id: string;
  username: string;
  role: "admin" | "member";
}

export interface ManagedUser extends AccountUser {
  disabled: boolean;
  createdAt: string;
}

export type DataKind = keyof DataRecords;
export type RemoteData = DataRecords;
export type DataSnapshot = RemoteData & { revision: number; initialized: boolean; generation?: string };
export type DataDelta = {
  baseRevision: number;
  revision: number;
  generation: string;
  initialized: true;
  changes: Changes;
};
export type SyncResult = DataSnapshot | DataDelta;

export class ApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

export const SESSION_INVALIDATED = "quartermaster:session-invalidated";
export const SESSION_STORAGE_KEY = "quartermaster:session-change";
let activeAccount: string | undefined;
let sessionGeneration = 0;

export function bindAccount(accountId: string) {
  if (activeAccount && activeAccount !== accountId) throw new Error("Reload to switch accounts.");
  activeAccount = accountId;
}

export function invalidateSession() {
  activeAccount = undefined;
  sessionGeneration += 1;
  window.dispatchEvent(new Event(SESSION_INVALIDATED));
}

export function notifyOtherTabs() {
  // This is only a refresh signal, never a session credential.
  try { localStorage.setItem(SESSION_STORAGE_KEY, crypto.randomUUID()); } catch { /* Focus checks and server identity checks remain active. */ }
}

async function request<T>(path: string, options?: RequestInit, decode: (response: Response) => Promise<T> = response => response.json()): Promise<T> {
  const generation = sessionGeneration;
  const account = activeAccount;
  const publicRequest = ["/api/auth/status", "/api/auth/me", "/api/auth/login", "/api/auth/setup"].includes(path);
  if (!publicRequest && !account) throw new ApiError("Reload and sign in before continuing.", 401);
  const response = await fetch(path, {
    ...options,
    credentials: "same-origin",
    cache: "no-store",
    headers: { "Content-Type": "application/json", "X-Quartermaster-Data-Schema": "3", ...options?.headers, ...(account ? { "X-Quartermaster-Account": account } : {}) },
  });
  if (generation !== sessionGeneration) throw new ApiError("The session changed. Reload before continuing.", 409);
  if (!response.ok) {
    const body = await response.json().catch(() => ({})) as { error?: string; code?: string };
    if (account && (response.status === 401 || body.code === "ACCOUNT_CHANGED")) invalidateSession();
    throw new ApiError(body.error ?? `Request failed (${response.status}).`, response.status);
  }
  if (response.status === 204) return undefined as T;
  const body = await decode(response);
  if (generation !== sessionGeneration) throw new ApiError("The session changed. Reload before continuing.", 409);
  return body;
}

export const authApi = {
  status: () => request<{ needsSetup: boolean; requiresSetupToken: boolean }>("/api/auth/status"),
  me: () => request<{ user: AccountUser }>("/api/auth/me"),
  setup: (username: string, password: string, setupToken?: string) => request<{ user: AccountUser }>("/api/auth/setup", { method: "POST", body: JSON.stringify({ username, password, setupToken }) }),
  login: (username: string, password: string) => request<{ user: AccountUser }>("/api/auth/login", { method: "POST", body: JSON.stringify({ username, password }) }),
  logout: () => request<void>("/api/auth/logout", { method: "POST", body: "{}" }),
  changePassword: (currentPassword: string, password: string) => request<void>("/api/auth/password", { method: "PUT", body: JSON.stringify({ currentPassword, password }) }),
};

export const usersApi = {
  list: () => request<{ users: ManagedUser[] }>("/api/users"),
  create: (username: string, password: string) => request<{ user: ManagedUser }>("/api/users", { method: "POST", body: JSON.stringify({ username, password }) }),
  update: (id: string, update: { disabled?: boolean; password?: string }) => request<{ user: ManagedUser }>(`/api/users/${encodeURIComponent(id)}`, { method: "PUT", body: JSON.stringify(update) }),
  delete: (id: string) => request<void>(`/api/users/${encodeURIComponent(id)}`, { method: "DELETE" }),
};

function writeHeaders(revision: number, generation?: string) {
  return {
    "If-Match": `"${revision}"`,
    "X-Quartermaster-Sync": "1",
    ...(generation ? { "X-Quartermaster-Generation": generation } : {}),
  };
}

export const dataApi = {
  exportBackup: () => request<Blob>("/api/data/export", undefined, response => {
    if (response.headers.get("content-type")?.split(";")[0] !== "application/json") throw new Error("Invalid backup response. Check the server version.");
    return response.blob();
  }),
  logSession: (input: LogPaintingSessionInput, revision: number, generation?: string) => request<SyncResult>("/api/painting-sessions", { method: "POST", headers: writeHeaders(revision, generation), body: JSON.stringify(input) }),
  getAll: () => request<DataSnapshot>("/api/data"),
  sync: (revision: number, generation: string) => request<SyncResult>(`/api/data?since=${revision}&generation=${encodeURIComponent(generation)}`),
  initialize: (data: RemoteData, revision: number, generation?: string) => request<DataSnapshot>("/api/data/initialize", { method: "POST", headers: writeHeaders(revision, generation), body: JSON.stringify(data) }),
  replaceAll: (data: RemoteData, revision: number, generation?: string) => request<DataSnapshot>("/api/data", { method: "PUT", headers: writeHeaders(revision, generation), body: JSON.stringify(data) }),
  patch: (changes: Changes, revision: number, generation?: string) => request<SyncResult>("/api/data", { method: "PATCH", headers: writeHeaders(revision, generation), body: JSON.stringify(changes) }),
  clear: (revision: number, generation?: string) => request<DataSnapshot>("/api/data", { method: "DELETE", headers: writeHeaders(revision, generation) }),
};

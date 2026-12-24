import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

beforeEach(() => { vi.resetModules(); });
afterEach(() => { vi.unstubAllGlobals(); });

describe("account-bound requests", () => {
  it("does not send account data before an account is bound", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const { dataApi } = await import("./api");
    await expect(dataApi.clear(0)).rejects.toThrow(/sign in/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("sends the displayed account on reads and writes and bypasses the HTTP cache", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetchMock);
    const { bindAccount, dataApi } = await import("./api");
    bindAccount("account-a");
    await dataApi.clear(3);
    expect(fetchMock).toHaveBeenCalledWith("/api/data", expect.objectContaining({
      cache: "no-store", credentials: "same-origin",
      headers: expect.objectContaining({ "X-Quartermaster-Account": "account-a", "If-Match": '"3"' }),
    }));
    expect(() => bindAccount("account-b")).toThrow(/Reload/);
  });

  it.each([
    { status: 401, body: { error: "Session expired." } },
    { status: 409, body: { code: "ACCOUNT_CHANGED", error: "Account changed." } },
  ])("invalidates the view for $status identity errors", async ({ status, body }) => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify(body), { status })));
    const api = await import("./api");
    const invalidated = vi.fn();
    window.addEventListener(api.SESSION_INVALIDATED, invalidated);
    api.bindAccount("account-a");
    try {
      await expect(api.dataApi.getAll()).rejects.toThrow(body.error);
      expect(invalidated).toHaveBeenCalledOnce();
      await expect(api.dataApi.clear(0)).rejects.toThrow(/sign in/);
    } finally { window.removeEventListener(api.SESSION_INVALIDATED, invalidated); }
  });

  it("does not report a failed logout as a revoked session", async () => {
    const fetchMock = vi.fn().mockRejectedValueOnce(new TypeError("Network unavailable"))
      .mockResolvedValueOnce(new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetchMock);
    const api = await import("./api");
    api.bindAccount("account-a");
    await expect(api.authApi.logout()).rejects.toThrow("Network unavailable");
    await expect(api.dataApi.clear(0)).resolves.toBeUndefined();
  });

  it("discards an in-flight response after another tab changes the session", async () => {
    let resolveResponse!: (response: Response) => void;
    vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>((resolve) => { resolveResponse = resolve; })));
    const api = await import("./api");
    api.bindAccount("account-a");
    const pending = api.dataApi.getAll();
    api.invalidateSession();
    resolveResponse(new Response(JSON.stringify({ entries: [{ id: "stale" }] })));
    await expect(pending).rejects.toThrow(/session changed/);
  });
});

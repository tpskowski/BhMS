import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AuthGate, useAuth } from "./auth";
import { ApiError } from "./api";

const mocks = vi.hoisted(() => ({
  me: vi.fn(), status: vi.fn(), logout: vi.fn(), hydrate: vi.fn(), select: vi.fn(), close: vi.fn(), notify: vi.fn(),
}));
vi.mock("./api", async (importOriginal) => {
  const original = await importOriginal<typeof import("./api")>();
  return { ...original, bindAccount: vi.fn(), notifyOtherTabs: mocks.notify,
    authApi: { ...original.authApi, me: mocks.me, status: mocks.status, logout: mocks.logout } };
});
vi.mock("./db", () => ({ closeAccountCache: mocks.close, hydrateFromServer: mocks.hydrate, selectAccountCache: mocks.select }));

function PrivateView() {
  const { user, logout } = useAuth();
  return <><p>Private data for {user.username}</p><button onClick={() => void logout()}>Sign out</button></>;
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.me.mockResolvedValue({ user: { id: "account-a", username: "painter", role: "member" } });
  mocks.hydrate.mockResolvedValue(undefined);
  mocks.logout.mockResolvedValue(undefined);
  mocks.status.mockResolvedValue({ needsSetup: false, requiresSetupToken: false });
});
afterEach(cleanup);

describe("account view lifecycle", () => {
  it("renders no intermediate screen until the session and account data are ready", async () => {
    let finishSession!: (session: unknown) => void;
    let finishHydration!: () => void;
    mocks.me.mockReturnValueOnce(new Promise((resolve) => { finishSession = resolve; }));
    mocks.hydrate.mockReturnValueOnce(new Promise<void>((resolve) => { finishHydration = resolve; }));
    const { container } = render(<AuthGate><PrivateView /></AuthGate>);
    expect(container).toBeEmptyDOMElement();
    expect(screen.queryByRole("textbox", { name: "Username" })).not.toBeInTheDocument();
    expect(screen.queryByText("Private data for painter")).not.toBeInTheDocument();
    await act(async () => finishSession({ user: { id: "account-a", username: "painter", role: "member" } }));
    expect(mocks.hydrate).toHaveBeenCalledOnce();
    expect(container).toBeEmptyDOMElement();
    expect(screen.queryByLabelText("Password")).not.toBeInTheDocument();
    await act(async () => finishHydration());
    expect(screen.getByText("Private data for painter")).toBeInTheDocument();
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it.each([false, true])("shows the correct signed-out screen only after the server confirms setup=%s", async (needsSetup) => {
    let finishStatus!: (status: unknown) => void;
    mocks.me.mockRejectedValueOnce(new ApiError("Not signed in", 401));
    mocks.status.mockReturnValueOnce(new Promise((resolve) => { finishStatus = resolve; }));
    const { container } = render(<AuthGate><PrivateView /></AuthGate>);
    await act(async () => {});
    expect(container).toBeEmptyDOMElement();
    expect(screen.queryByLabelText("Username")).not.toBeInTheDocument();
    await act(async () => finishStatus({ needsSetup, requiresSetupToken: false }));
    expect(screen.getByRole("heading", { name: needsSetup ? "Create the administrator" : "Return to the archive" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: needsSetup ? "Create administrator" : "Sign in" })).toBeEnabled();
    expect(mocks.hydrate).not.toHaveBeenCalled();
  });

  it("shows an actionable error instead of remaining blank if startup fails", async () => {
    mocks.me.mockRejectedValueOnce(new Error("Network unavailable"));
    render(<AuthGate><PrivateView /></AuthGate>);
    expect(await screen.findByText("BhMS could not load your account.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Sign in" })).toBeEnabled();
  });

  it("selects the account cache before mounting private content", async () => {
    render(<AuthGate><PrivateView /></AuthGate>);
    await screen.findByText("Private data for painter");
    expect(mocks.select).toHaveBeenCalledWith("account-a");
    expect(mocks.select.mock.invocationCallOrder[0]).toBeLessThan(mocks.hydrate.mock.invocationCallOrder[0]);
  });

  it("unmounts private content when another tab changes its session", async () => {
    render(<AuthGate><PrivateView /></AuthGate>);
    await screen.findByText("Private data for painter");
    act(() => window.dispatchEvent(new StorageEvent("storage", { key: "quartermaster:session-change", newValue: "test-change" })));
    expect(screen.queryByText("Private data for painter")).not.toBeInTheDocument();
    expect(screen.getByText("Session ended or changed")).toBeInTheDocument();
    expect(mocks.close).toHaveBeenCalledOnce();
  });

  it("keeps the user signed in and displays an error when logout cannot reach the server", async () => {
    mocks.logout.mockRejectedValueOnce(new Error("Network unavailable"));
    render(<AuthGate><PrivateView /></AuthGate>);
    await screen.findByText("Private data for painter");
    fireEvent.click(screen.getByText("Sign out"));
    expect(await screen.findByRole("alert")).toHaveTextContent("Sign out failed: Network unavailable");
    expect(screen.getByText("Private data for painter")).toBeInTheDocument();
    expect(mocks.notify).not.toHaveBeenCalled();
    expect(mocks.close).not.toHaveBeenCalled();
  });

  it("broadcasts successful logout and removes private content", async () => {
    render(<AuthGate><PrivateView /></AuthGate>);
    await screen.findByText("Private data for painter");
    fireEvent.click(screen.getByText("Sign out"));
    await screen.findByText("Session ended or changed");
    expect(mocks.notify).toHaveBeenCalledOnce();
    expect(screen.queryByText("Private data for painter")).not.toBeInTheDocument();
  });
});

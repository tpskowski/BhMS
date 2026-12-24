import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
import { OverviewPage } from "./OverviewPage";
import type { CollectionEntry } from "../types";

// jsdom does not implement the native dialog lifecycle.
vi.mock("../components/Sheet", () => ({
  Sheet: ({ title, children, onClose }: { title: string; children: React.ReactNode; onClose: () => void }) =>
    <dialog open aria-label={title}><button onClick={onClose}>Close</button>{children}</dialog>,
}));

const mocks = vi.hoisted(() => ({ entries: [] as CollectionEntry[] }));
vi.mock("dexie-react-hooks", () => ({ useLiveQuery: (read: () => unknown) => read() }));
vi.mock("../db", () => ({ db: { entries: { toArray: () => mocks.entries }, paintRecipes: { toArray: () => [] }, paints: { toArray: () => [] }, paintCompanies: { toArray: () => [] } } }));
vi.mock("../components/EntryDrawer", () => ({ EntryDrawer: () => null }));
afterEach(cleanup);
const stamp = "2026-09-27T12:00:00.000Z";
const model: CollectionEntry = { id: "one", name: "Unknown batch", category: "miniature", ownership: "owned", hobbyStatus: "painted", quantity: "?", paid: 10, gameSystem: "Game A", createdAt: stamp, updatedAt: stamp };

describe("overview quantity statistics", () => {
  it("lets users search every system beyond the preview and open scoped results", () => {
    mocks.entries = Array.from({ length: 8 }, (_, i) => ({ ...model, id: String(i), gameSystem: `System ${i + 1}`, quantity: 10 - i }));
    mocks.entries.push({ ...model, id: "other", gameSystem: undefined }, { ...model, id: "sold", gameSystem: "Off list", ownership: "sold" });
    render(<MemoryRouter><OverviewPage /></MemoryRouter>);
    expect(screen.queryByRole("link", { name: /System 8/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /View all systems.*9/ }));
    const dialog = within(screen.getByRole("dialog", { name: "All systems" }));
    expect(dialog.getAllByRole("link")).toHaveLength(9);
    expect(dialog.getByRole("link", { name: /System 8/ })).toHaveAttribute("href", "/miniatures?scope=painting&system=System+8");
    fireEvent.change(dialog.getByLabelText("Search systems"), { target: { value: "unassigned" } });
    expect(dialog.getAllByRole("link")).toHaveLength(1);
    expect(dialog.getByRole("link", { name: /Unassigned/ })).toHaveAttribute("href", "/miniatures?scope=painting&system=");
    fireEvent.click(dialog.getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("counts unknown quantities as zero and keeps spending out of the overview", () => {
    mocks.entries = [model, { ...model, id: "two", quantity: 4 }, { ...model, id: "three", hobbyStatus: "primed", quantity: 6 }];
    render(<MemoryRouter><OverviewPage /></MemoryRouter>);
    const summary = within(screen.getByRole("region", { name: "Collection summary" }));
    expect(summary.getByText("4 of 10")).toBeInTheDocument();
    expect(summary.getByText(/1 record has unknown quantity/)).toBeInTheDocument();
    expect(summary.queryByText(/\$/)).not.toBeInTheDocument();
    expect(summary.getByText(/6 remaining/)).toBeInTheDocument();
    expect(summary.getByText("40%")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /View all systems/ })).not.toBeInTheDocument();
  });

  it("limits progress to owned and preordered models and links to scoped results", () => {
    mocks.entries = [
      { ...model, quantity: 1 },
      { ...model, id: "two", category: "terrain", ownership: "preordered", hobbyStatus: "prepainted", quantity: 3 },
      { ...model, id: "three", category: "collectible", hobbyStatus: "primed", quantity: 4 },
      { ...model, id: "book", category: "accessory", quantity: 12 },
      { ...model, id: "supply", category: "supply", quantity: 100 },
      { ...model, id: "sold", ownership: "sold", quantity: 9 },
      { ...model, id: "wish", ownership: "wishlist", quantity: 20 },
    ];
    render(<MemoryRouter><OverviewPage /></MemoryRouter>);
    expect(screen.getByText("4 of 8")).toBeInTheDocument();
    expect(screen.getByText("50%")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Primed 4" })).toHaveAttribute("href", "/miniatures?scope=painting&status=primed");
    expect(screen.getByRole("link", { name: /Game A/ })).toHaveAttribute("href", "/miniatures?scope=painting&system=Game+A");
  });

  it("keeps all-unknown rankings and painting percentages finite", () => {
    mocks.entries = [model];
    const { container } = render(<MemoryRouter><OverviewPage /></MemoryRouter>);
    expect(screen.getByText("0%")).toBeInTheDocument();
    expect(container.querySelector(".rank-bar i")).toHaveStyle({ width: "0%" });
    expect(container.innerHTML).not.toMatch(/NaN|Infinity/);
  });
});

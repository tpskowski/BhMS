import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
import App from "./App";
import type { CollectionEntry, EntryCategory } from "./types";

const mock = vi.hoisted(() => ({ entries: [] as CollectionEntry[] }));
vi.mock("dexie-react-hooks", () => ({ useLiveQuery: (read: () => unknown) => read() }));
vi.mock("./db", () => ({
  db: {
    entries: {
      toArray: () => mock.entries,
      count: () => mock.entries.length,
      where: () => ({
        anyOf: (...states: string[]) => ({ toArray: () => mock.entries.filter((entry) => states.includes(entry.ownership)) }),
        equals: (state: string) => ({ count: () => mock.entries.filter(entry => entry.ownership === state).length, toArray: () => mock.entries.filter((entry) => entry.ownership === state) }),
      }),
    },
    customCatalog: { toArray: () => [] },
  },
  getDataRevision: () => 1, saveEntry: vi.fn(), saveRecord: vi.fn(),
}));
vi.mock("./auth", () => ({ useAuth: () => ({ user: { username: "tester" }, logout: vi.fn() }) }));
vi.mock("./components/ThemeControl", () => ({ ThemeControl: () => null }));
vi.mock("./pages/OverviewPage", () => ({ OverviewPage: () => null }));
vi.mock("./pages/CatalogPage", () => ({ CatalogPage: () => null }));
vi.mock("./pages/SettingsPage", () => ({ SettingsPage: () => null }));
vi.mock("./pages/PaintingPage", () => ({ PaintingPage: () => null }));

afterEach(cleanup);
const stamp = "2026-10-08T12:00:00.000Z";
function entry(category: EntryCategory, ownership: CollectionEntry["ownership"] = "owned"): CollectionEntry {
  return { id: `${category}-${ownership}`, name: `${category} item`, category, ownership, hobbyStatus: "unknown", quantity: 1, createdAt: stamp, updatedAt: stamp };
}

describe("collection navigation", () => {
  it("keeps the overview scope when drilling down and sorts the combined quantity of stacks", () => {
    const base = { ...entry("miniature"), hobbyStatus: "primed" as const, quantity: 5 };
    mock.entries = [base, { ...base, id: "copy" }, { ...base, id: "other", quantity: 8, name: "Archers" },
      { ...base, id: "sold", name: "Sold model", ownership: "sold" }, entry("terrain")];
    const { container } = render(<MemoryRouter initialEntries={["/miniatures?scope=painting&status=primed"]}><App /></MemoryRouter>);
    expect(screen.queryByText("Sold model")).not.toBeInTheDocument();
    expect(screen.getByTitle("2 displayed rows")).toHaveTextContent("18 models · 3 records");
    fireEvent.change(screen.getByRole("combobox", { name: "Sort miniatures" }), { target: { value: "quantity-desc" } });
    expect(container.querySelector(".record-name strong")).toHaveTextContent("miniature item");
    fireEvent.click(screen.getByRole("button", { name: "Remove Owned & preordered filter" }));
    expect(screen.getByText("Sold model")).toBeInTheDocument();
  });

  it("moves spending to Cost Tracking and keeps paid allocations in miniature details", () => {
    mock.entries = [{ ...entry("miniature"), paid: 12.50 }];
    const { container } = render(<MemoryRouter initialEntries={["/miniatures"]}><App /></MemoryRouter>);
    expect(screen.getByTitle("1 displayed row")).toHaveTextContent("1 model · 1 record");
    expect(screen.queryByRole("columnheader", { name: "Paid" })).not.toBeInTheDocument();
    expect(screen.queryByText(/\$/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Edit miniature item" }));
    expect(screen.getByLabelText("Paid allocation")).toHaveValue(12.50);
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    fireEvent.click(within(container.querySelector(".sidebar")! as HTMLElement).getByRole("link", { name: "Cost Tracking" }));
    expect(screen.getByRole("heading", { name: "Cost Tracking" })).toBeInTheDocument();
    expect(within(screen.getByRole("region", { name: "Cost summary" })).getByText("$12.50")).toBeInTheDocument();
  });
  it("displays and searches boxed set labels on miniature records", async () => {
    mock.entries = [{ ...entry("miniature"), name: "Terminators", boxedSet: "Leviathan" }, { ...entry("terrain"), name: "Ruins" }];
    render(<MemoryRouter initialEntries={["/miniatures"]}><App /></MemoryRouter>);
    expect(screen.getByText("Boxed Set: Leviathan")).toBeInTheDocument();
    fireEvent.change(screen.getByRole("textbox", { name: "Search collection" }), { target: { value: "leviathan" } });
    await waitFor(() => expect(screen.queryByText("Ruins")).not.toBeInTheDocument());
    expect(screen.getByText("Terminators")).toBeInTheDocument();
  });
  it("sorts miniatures by faction and manufacturer with unassigned records last and stacks intact", async () => {
    const records = [
      { name: "Alpha", faction: "Zeta", manufacturer: "Acme" },
      { name: "Bravo", faction: "Alpha", manufacturer: "Zenith" },
      { name: "Charlie", faction: "Alpha", manufacturer: "Acme" },
      { name: "Delta", faction: " ", manufacturer: undefined },
    ].map((record) => ({ ...entry("miniature"), ...record, id: record.name }));
    mock.entries = [...records, { ...records[1], id: "bravo-copy" }];
    const { container } = render(<MemoryRouter initialEntries={["/miniatures"]}><App /></MemoryRouter>);
    const names = () => Array.from(container.querySelectorAll(".record-name > strong"), (node) => node.firstChild?.textContent);
    const sort = screen.getByRole("combobox", { name: "Sort miniatures" });
    expect(names()).toEqual(["Alpha", "Bravo", "Charlie", "Delta"]);
    fireEvent.change(sort, { target: { value: "faction-asc" } });
    expect(names()).toEqual(["Bravo", "Charlie", "Alpha", "Delta"]);
    expect(screen.getByRole("button", { name: "Expand Bravo records" })).toBeInTheDocument();
    fireEvent.change(sort, { target: { value: "faction-desc" } });
    expect(names()).toEqual(["Alpha", "Bravo", "Charlie", "Delta"]);
    fireEvent.change(sort, { target: { value: "manufacturer-asc" } });
    expect(names()).toEqual(["Alpha", "Charlie", "Bravo", "Delta"]);
    fireEvent.change(sort, { target: { value: "manufacturer-desc" } });
    expect(names()).toEqual(["Bravo", "Alpha", "Charlie", "Delta"]);
    fireEvent.click(screen.getByRole("checkbox", { name: /^Stack matching records/ }));
    await waitFor(() => expect(names()).toEqual(["Bravo", "Bravo", "Alpha", "Charlie", "Delta"]));
    fireEvent.change(screen.getByRole("textbox", { name: "Search collection" }), { target: { value: "Acme" } });
    await waitFor(() => expect(names()).toEqual(["Alpha", "Charlie"]));
  });

  it("opens HTML paint charts from the Supplies route", () => {
    render(<MemoryRouter initialEntries={["/supplies/charts"]}><App /></MemoryRouter>);
    expect(screen.getByRole("heading", { name: "Paint charts", level: 1 })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Paint charts" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("status")).toHaveTextContent("144 paints shown");
  });
  it("shows accessories by default and hides typed accessories without hiding books or unclassified records", async () => {
    mock.entries = [
      ...["Book", "Rulebook", "PDF", "Cards", " Dice ", "Tokens", "Battlemap", "Game mat"].map((itemType) => ({ ...entry("accessory"), id: itemType, name: `${itemType.trim()} record`, itemType })),
      { ...entry("accessory"), name: "Unclassified record" }, entry("board-game"),
    ];
    render(<MemoryRouter initialEntries={["/books"]}><App /></MemoryRouter>);
    const checkbox = screen.getByRole("checkbox", { name: /^Show accessories/ });
    expect(checkbox).toBeChecked();
    expect(screen.getByText("Cards record")).toBeInTheDocument();
    fireEvent.click(checkbox);
    await waitFor(() => {
      for (const name of ["Cards", "Dice", "Tokens", "Battlemap", "Game mat"]) expect(screen.queryByText(`${name} record`)).not.toBeInTheDocument();
    });
    for (const name of ["Book", "Rulebook", "PDF", "Unclassified"]) expect(screen.getByText(`${name} record`)).toBeInTheDocument();
    expect(screen.getByText("board-game item")).toBeInTheDocument();
    expect(screen.getByTitle("5 displayed rows")).toHaveTextContent("5 items · 5 records");
    fireEvent.click(screen.getByRole("button", { name: "Clear 1" }));
    expect(checkbox).toBeChecked();
    expect(screen.getByText("Cards record")).toBeInTheDocument();
  });

  it("splits the left rail and resets filters when switching sections", () => {
    mock.entries = [entry("miniature"), entry("terrain"), entry("collectible"), entry("accessory"), entry("board-game"), entry("supply"), entry("terrain", "wishlist")];
    const { container } = render(<MemoryRouter initialEntries={["/collection"]}><App /></MemoryRouter>);
    const rail = within(container.querySelector(".sidebar")! as HTMLElement);
    expect(rail.queryByRole("link", { name: "Collection" })).not.toBeInTheDocument();
    expect(rail.getByRole("link", { name: "Miniatures" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("heading", { name: "Miniatures" })).toBeInTheDocument();
    for (const category of ["miniature", "terrain", "collectible"]) expect(screen.getByText(`${category} item`)).toBeInTheDocument();
    expect(screen.queryByText("accessory item")).not.toBeInTheDocument();
    expect(screen.queryByText("supply item")).not.toBeInTheDocument();
    fireEvent.change(screen.getByRole("textbox", { name: "Search collection" }), { target: { value: "terrain" } });
    fireEvent.click(rail.getByRole("link", { name: "Books" }));
    expect(screen.getByRole("textbox", { name: "Search collection" })).toHaveValue("");
    expect(screen.getByText("accessory item")).toBeInTheDocument();
    expect(screen.getByText("board-game item")).toBeInTheDocument();
    expect(screen.queryByText("terrain item")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Add record" }));
    expect(screen.getByLabelText("Category")).toHaveValue("accessory");
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    fireEvent.click(rail.getByRole("link", { name: "Supplies" }));
    expect(screen.getByText("supply item")).toBeInTheDocument();
    expect(screen.queryByText("accessory item")).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Paint library" })).toHaveAttribute("href", "/supplies/paints");
    fireEvent.click(screen.getByRole("button", { name: "Add record" }));
    expect(screen.getByLabelText("Category")).toHaveValue("supply");
  });

  it("keeps the wishlist across categories and includes preordered and sold inventory", () => {
    mock.entries = [entry("accessory", "wishlist"), entry("supply", "wishlist"), entry("accessory", "preordered"), entry("accessory", "sold")];
    const { container } = render(<MemoryRouter initialEntries={["/books"]}><App /></MemoryRouter>);
    expect(screen.getByTitle("2 displayed rows")).toHaveTextContent("2 items · 2 records");
    fireEvent.click(within(container.querySelector(".sidebar")! as HTMLElement).getByRole("link", { name: "Wishlist" }));
    expect(screen.getByText("accessory item")).toBeInTheDocument();
    expect(screen.getByText("supply item")).toBeInTheDocument();
  });
});

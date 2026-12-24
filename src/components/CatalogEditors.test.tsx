import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EntryDrawer } from "./EntryDrawer";
import { RecipeDrawer } from "../pages/PaintingPage";
import type { CatalogItem, CollectionEntry, PaintRecipe } from "../types";

const mocks = vi.hoisted(() => ({ catalog: [] as CatalogItem[], saveEntry: vi.fn(), saveRecord: vi.fn(), revision: 4 }));
vi.mock("dexie-react-hooks", () => ({ useLiveQuery: () => mocks.catalog }));
vi.mock("../db", () => ({ db: {}, saveEntry: mocks.saveEntry, saveRecord: mocks.saveRecord, getDataRevision: () => mocks.revision, deleteRecords: vi.fn(), logSession: vi.fn() }));
const stamp = "2026-09-26T12:00:00.000Z";
function item(id: string, type: CatalogItem["type"], value: string, parentId?: string): CatalogItem {
  return { id, type, value, parentId, source: "user", createdAt: stamp, updatedAt: stamp };
}
const catalog = [item("publisher", "manufacturer", "Publisher"), item("maker", "manufacturer", "Independent maker"),
  item("game-a", "gameSystem", "Game A", "publisher"), item("game-b", "gameSystem", "Game B"),
  item("guard-a", "faction", "Guard", "game-a"), item("guard-b", "faction", "Guard", "game-b")];
const model: CollectionEntry = { id: "model-a", name: "Trooper A", category: "miniature", ownership: "owned", hobbyStatus: "primed", quantity: 1,
  manufacturer: "Publisher", manufacturerId: "publisher", gameSystem: "Game A", gameSystemId: "game-a", faction: "Guard", factionId: "guard-a", createdAt: stamp, updatedAt: stamp };
const otherModel: CollectionEntry = { ...model, id: "model-b", name: "Trooper B", gameSystem: "Game B", gameSystemId: "game-b", factionId: "guard-b" };
const recipe: PaintRecipe = { id: "recipe", name: "Scheme", factions: ["Guard"], factionIds: [], modelIds: [], steps: [], createdAt: stamp, updatedAt: stamp };

beforeEach(() => { vi.clearAllMocks(); mocks.catalog = catalog; mocks.revision = 4; mocks.saveEntry.mockResolvedValue("model"); mocks.saveRecord.mockResolvedValue(undefined); });
afterEach(cleanup);

describe("identity-based collection editor", () => {
  it.each(["?", "0", "12"])("edits and saves quantity %s without replacing unknown with zero", async (value) => {
    render(<EntryDrawer open entry={{ ...model, quantity: "?" }} defaultOwnership="owned" onClose={vi.fn()} />);
    const input = screen.getByRole("textbox", { name: /^Quantity/ });
    expect(input).toHaveValue("?");
    fireEvent.change(input, { target: { value } });
    expect(input).toBeValid();
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(mocks.saveEntry).toHaveBeenCalledWith(expect.objectContaining({ quantity: value === "?" ? "?" : Number(value) }), 4));
  });

  it.each(["-1", "1.5", "abc", ""])("rejects invalid quantity %s in the form", (value) => {
    render(<EntryDrawer open entry={model} defaultOwnership="owned" onClose={vi.fn()} />);
    const input = screen.getByRole("textbox", { name: /^Quantity/ });
    fireEvent.change(input, { target: { value } });
    expect(input).toBeInvalid();
  });

  it("keeps game and faction when changing maker, and saves IDs with display labels", async () => {
    const close = vi.fn();
    render(<EntryDrawer open entry={model} defaultOwnership="owned" onClose={close} />);
    fireEvent.change(screen.getByLabelText("Company or maker"), { target: { value: "maker" } });
    expect(screen.getByLabelText("Game or system")).toHaveValue("game-a");
    expect(screen.getByLabelText("Faction")).toHaveValue("guard-a");
    expect(within(screen.getByLabelText("Game or system")).getByRole("option", { name: "Game A" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(close).toHaveBeenCalledOnce());
    expect(mocks.saveEntry).toHaveBeenCalledWith(expect.objectContaining({ manufacturerId: "maker", manufacturer: "Independent maker", gameSystemId: "game-a", factionId: "guard-a" }), 4);
  });

  it("filters factions by game ID and clears a previous game's faction selection", () => {
    render(<EntryDrawer open entry={model} defaultOwnership="owned" onClose={vi.fn()} />);
    expect(within(screen.getByLabelText("Faction")).getAllByRole("option").map((option) => (option as HTMLOptionElement).value)).toEqual(["", "guard-a", "__custom"]);
    fireEvent.change(screen.getByLabelText("Game or system"), { target: { value: "game-b" } });
    expect(screen.getByLabelText("Faction")).toHaveValue("");
    expect(within(screen.getByLabelText("Faction")).getAllByRole("option").map((option) => (option as HTMLOptionElement).value)).toEqual(["", "guard-b", "__custom"]);
  });

  it("keeps unresolved custom text and permits explicitly resolving it", async () => {
    render(<EntryDrawer open entry={{ ...model, factionId: undefined }} defaultOwnership="owned" onClose={vi.fn()} />);
    expect(screen.getByLabelText("Custom faction")).toHaveValue("Guard");
    fireEvent.change(screen.getByLabelText("Faction"), { target: { value: "guard-a" } });
    expect(screen.queryByLabelText("Custom faction")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(mocks.saveEntry).toHaveBeenCalledWith(expect.objectContaining({ factionId: "guard-a", faction: "Guard" }), 4));
  });
});

describe("identity-based recipe editor", () => {
  it("distinguishes same-name factions by system and retains unresolved labels until reviewed", async () => {
    const close = vi.fn();
    render(<RecipeDrawer open recipe={recipe} paints={[]} companies={[]} entries={[model, otherModel]} catalog={catalog} onClose={close} />);
    fireEvent.click(screen.getByRole("button", { name: "Details & links" }));
    fireEvent.click(screen.getByRole("button", { name: "Guard · Game A" }));
    expect(screen.getByRole("checkbox", { name: /Trooper A/ })).toBeInTheDocument();
    expect(screen.queryByRole("checkbox", { name: /Trooper B/ })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Guard · Game B" })).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(screen.getByRole("button", { name: "Save recipe" }));
    await waitFor(() => expect(close).toHaveBeenCalledOnce());
    expect(mocks.saveRecord).toHaveBeenCalledWith("paintRecipes", expect.objectContaining({ factionIds: ["guard-a"], factions: ["Guard"] }), 4);
  });

  it("explicitly removes a reviewed legacy label without losing model links when filters change", async () => {
    render(<RecipeDrawer open recipe={{ ...recipe, modelIds: [model.id] }} paints={[]} companies={[]} entries={[model, otherModel]} catalog={catalog} onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Details & links" }));
    fireEvent.click(screen.getByRole("button", { name: "Guard · Game B" }));
    expect(screen.getByRole("checkbox", { name: /Trooper A/ })).toBeChecked();
    fireEvent.click(screen.getByRole("button", { name: "Remove unlinked label Guard" }));
    fireEvent.click(screen.getByRole("button", { name: "Save recipe" }));
    await waitFor(() => expect(mocks.saveRecord).toHaveBeenCalledWith("paintRecipes", expect.objectContaining({ factionIds: ["guard-b"], factions: [], modelIds: [model.id] }), 4));
  });
});

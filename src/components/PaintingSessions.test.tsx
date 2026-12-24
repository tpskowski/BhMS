import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SessionDrawer, SessionLedger } from "./PaintingSessions";
import type { CollectionEntry, PaintRecipe, PaintingSession } from "../types";

const mocks = vi.hoisted(() => ({ log: vi.fn(), save: vi.fn(), revision: 3 }));
vi.mock("../db", () => ({ getDataRevision: () => mocks.revision, logSession: mocks.log, saveRecord: mocks.save }));
const stamp = "2026-09-26T12:00:00.000Z";
const model: CollectionEntry = { id: "model", name: "Trooper", faction: "Blue legion", category: "miniature", ownership: "owned", hobbyStatus: "primed", quantity: 1, createdAt: stamp, updatedAt: stamp };
const recipe: PaintRecipe = { id: "recipe", name: "Blue armour", steps: [], factions: [], modelIds: [model.id], createdAt: stamp, updatedAt: stamp };
const session: PaintingSession = { id: "session", title: "Highlights", date: "2026-09-25", durationMinutes: 45, modelIds: [model.id], notes: "Keep the brush damp", statusApplied: "wip", createdAt: stamp, updatedAt: stamp,
  recipeSnapshot: { recipeId: "deleted-recipe", name: "Historical blue", capturedAt: stamp, steps: [{ id: "step", area: "Armour", technique: "Basecoat", mix: "2:1", notes: "Two coats", paint: { id: "deleted-paint", name: "Old blue", companyName: "Old company", productCode: "B1" } }] } };

beforeEach(() => { vi.clearAllMocks(); mocks.revision = 3; mocks.log.mockResolvedValue(undefined); mocks.save.mockResolvedValue(undefined); });
afterEach(cleanup);

function fillSession() {
  fireEvent.change(screen.getByLabelText("Session title"), { target: { value: "Highlights" } });
  fireEvent.change(screen.getByLabelText("Date"), { target: { value: "2026-09-25" } });
  fireEvent.change(screen.getByLabelText("Time spent (minutes)"), { target: { value: "45" } });
  fireEvent.click(screen.getByRole("checkbox", { name: /Trooper/ }));
  fireEvent.change(screen.getByLabelText("Recipe used"), { target: { value: recipe.id } });
}

describe("session editor", () => {
  it("distinguishes identical imports by current status and source through selection and save", async () => {
    const first = { ...model, legacy: { sheet: "Collection", row: 247 } };
    const second = { ...model, id: "second", hobbyStatus: "assembled" as const, legacy: { sheet: "Collection", row: 248 } };
    render(<SessionDrawer entries={[first, second]} recipes={[]} onClose={vi.fn()} />);
    expect(screen.getByRole("checkbox", { name: /Trooper.*Primed.*Collection.*row 247/ })).not.toBeChecked();
    fireEvent.change(screen.getByLabelText("Search session models"), { target: { value: "row 248" } });
    expect(screen.getAllByRole("checkbox")).toHaveLength(1);
    fireEvent.click(screen.getByRole("checkbox", { name: /Trooper.*Assembled.*Collection.*row 248/ }));
    fireEvent.change(screen.getByLabelText("Search session models"), { target: { value: "Primed" } });
    expect(screen.getByRole("button", { name: /Unlink Trooper.*row 248/ })).toBeVisible();
    fireEvent.change(screen.getByLabelText("Session title"), { target: { value: "Shading" } });
    fireEvent.change(screen.getByLabelText("Update selected models to"), { target: { value: "painted" } });
    fireEvent.click(screen.getByRole("button", { name: "Log session" }));
    await waitFor(() => expect(mocks.log).toHaveBeenCalledWith(expect.objectContaining({
      modelIds: [second.id], hobbyStatus: "painted"
    }), 3));
  });

  it("distinguishes manual duplicates even when filtering leaves just one result", () => {
    const other = { ...model, id: "second", storage: "Tray B" };
    render(<SessionDrawer entries={[model, other]} recipes={[]} onClose={vi.fn()} />);
    fireEvent.change(screen.getByLabelText("Search session models"), { target: { value: "Tray B" } });
    fireEvent.click(screen.getByRole("checkbox", { name: /Record 2 of 2/ }));
    expect(screen.getByRole("button", { name: /Unlink Trooper.*Record 2 of 2/ })).toBeVisible();
  });

  it("preselects an unambiguous recipe when no specific model was requested", () => {
    render(<SessionDrawer entries={[model]} recipes={[recipe]} initialRecipe={recipe} onClose={vi.fn()} />);
    expect(screen.getByRole("checkbox", { name: /Trooper/ })).toBeChecked();
    expect(screen.getByRole("button", { name: "Log session" })).toBeEnabled();
  });

  it("logs only the model opened from the bench even when it shares a recipe", async () => {
    const terrain = { ...model, name: "Wall", id: "wall", category: "terrain" as const };
    const shared = { ...recipe, modelIds: [model.id, terrain.id] };
    const saved = vi.fn();
    render(<SessionDrawer entries={[model, terrain, { ...model, id: "old", ownership: "sold", name: "Old model" }]}
      recipes={[shared]} initialRecipe={shared} initialModelId={terrain.id} onSaved={saved} onClose={vi.fn()} />);
    expect(screen.getByLabelText("Session title")).toHaveValue(recipe.name);
    expect(screen.getByRole("checkbox", { name: /Trooper/ })).not.toBeChecked();
    expect(screen.queryByText(/Old model/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Log session" }));
    await waitFor(() => expect(saved).toHaveBeenCalledOnce());
    expect(mocks.log).toHaveBeenCalledWith(expect.objectContaining({ modelIds: [terrain.id], recipeId: recipe.id, hobbyStatus: undefined }), 3);
  });

  it("requires an explicit model selection when opening a shared recipe from the index", () => {
    const other = { ...model, id: "two", ownership: "preordered" as const };
    const shared = { ...recipe, modelIds: [model.id, other.id] };
    render(<SessionDrawer entries={[model, other]} recipes={[shared]} initialRecipe={shared} onClose={vi.fn()} />);
    expect(screen.getByText("Choose models (0 selected)")).toBeVisible();
    expect(screen.getByRole("button", { name: "Log session" })).toBeDisabled();
  });

  it("requires a model and leaves status unchanged by default", async () => {
    const close = vi.fn();
    render(<SessionDrawer entries={[model]} recipes={[recipe]} onClose={close} />);
    expect(screen.getByRole("button", { name: "Log session" })).toBeDisabled();
    expect(screen.getByLabelText("Session title")).toHaveFocus();
    fillSession();
    expect(screen.getByLabelText("Update selected models to")).toHaveValue("");
    fireEvent.click(screen.getByRole("button", { name: "Log session" }));
    await waitFor(() => expect(close).toHaveBeenCalledOnce());
    expect(mocks.log).toHaveBeenCalledWith(expect.objectContaining({ title: "Highlights", date: "2026-09-25", durationMinutes: 45, modelIds: [model.id], recipeId: recipe.id, hobbyStatus: undefined }), 3);
    expect(mocks.save).not.toHaveBeenCalled();
  });

  it("passes only an explicitly chosen status and retains the editor's original revision", async () => {
    const close = vi.fn();
    const { rerender } = render(<SessionDrawer entries={[model]} recipes={[recipe]} onClose={close} />);
    fillSession();
    fireEvent.change(screen.getByLabelText("Update selected models to"), { target: { value: "painted" } });
    mocks.revision = 9;
    rerender(<SessionDrawer entries={[model]} recipes={[recipe]} onClose={close} />);
    fireEvent.click(screen.getByRole("button", { name: "Log session" }));
    await waitFor(() => expect(mocks.log).toHaveBeenCalledWith(expect.objectContaining({ hobbyStatus: "painted" }), 3));
  });

  it("keeps unsaved work visible when the server rejects a session", async () => {
    mocks.log.mockRejectedValueOnce(new Error("Account changed. Copy your notes, then reload."));
    const close = vi.fn();
    render(<SessionDrawer entries={[model]} recipes={[recipe]} onClose={close} />);
    fillSession();
    fireEvent.change(screen.getByLabelText("Session notes"), { target: { value: "Unsaved notes" } });
    fireEvent.click(screen.getByRole("button", { name: "Log session" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Account changed");
    expect(screen.getByLabelText("Session notes")).toHaveValue("Unsaved notes");
    expect(close).not.toHaveBeenCalled();
  });

  it("edits session notes without replacing the historical recipe or reapplying status", async () => {
    const close = vi.fn();
    render(<SessionDrawer session={session} entries={[model]} recipes={[]} onClose={close} />);
    expect(screen.queryByLabelText("Recipe used")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Update selected models to")).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Session notes"), { target: { value: "Corrected notes" } });
    fireEvent.click(screen.getByRole("button", { name: "Save session" }));
    await waitFor(() => expect(close).toHaveBeenCalledOnce());
    expect(mocks.save).toHaveBeenCalledWith("paintingSessions", expect.objectContaining({ ...session, notes: "Corrected notes", updatedAt: expect.any(String) }), 3);
    expect(mocks.log).not.toHaveBeenCalled();
  });

  it("retains selected models when searching and supports keyboard focus wrapping", () => {
    const close = vi.fn();
    render(<SessionDrawer entries={[model]} recipes={[]} onClose={close} />);
    fireEvent.click(screen.getByRole("checkbox", { name: /Trooper/ }));
    fireEvent.change(screen.getByLabelText("Search session models"), { target: { value: "no match" } });
    expect(screen.getByRole("button", { name: "Unlink Trooper" })).toBeInTheDocument();
    const save = screen.getByRole("button", { name: "Log session" });
    save.focus();
    fireEvent.keyDown(save, { key: "Tab" });
    expect(screen.getByRole("button", { name: "Close" })).toHaveFocus();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(close).toHaveBeenCalledOnce();
  });
});

describe("session ledger", () => {
  it("identifies the original record after its painting status changes", () => {
    const entry = { ...model, hobbyStatus: "painted" as const, legacy: { sheet: "Collection", row: 248 } };
    render(<SessionLedger sessions={[session]} entries={[entry]} query="row 248" onEdit={vi.fn()} onDelete={vi.fn()} onNew={vi.fn()} />);
    expect(screen.getByText("Trooper (Collection · row 248)")).toBeInTheDocument();
  });

  it("displays the saved recipe without needing the live paint library and filters by faction", () => {
    const edit = vi.fn(), remove = vi.fn();
    render(<SessionLedger sessions={[session]} entries={[model]} query="blue legion" onEdit={edit} onDelete={remove} onNew={vi.fn()} />);
    expect(screen.getByRole("heading", { name: "Highlights" })).toBeInTheDocument();
    fireEvent.click(screen.getByText("Saved recipe · Historical blue"));
    expect(screen.getByText("Old company · Old blue (B1)")).toBeVisible();
    expect(screen.getByText("Mix: 2:1")).toBeVisible();
    expect(screen.getByText("Two coats")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Edit Highlights" }));
    expect(edit).toHaveBeenCalledWith(session);
    fireEvent.click(screen.getByRole("button", { name: "Delete Highlights" }));
    expect(remove).toHaveBeenCalledWith(session);
  });

  it("sorts by session date and distinguishes no history from no search matches", () => {
    const props = { entries: [model], onEdit: vi.fn(), onDelete: vi.fn(), onNew: vi.fn() };
    const { rerender } = render(<SessionLedger {...props} sessions={[session, { ...session, id: "newer", title: "Newest", date: "2026-09-26" }]} query="" />);
    expect(screen.getAllByRole("heading").map((heading) => heading.textContent)).toEqual(["Newest", "Highlights"]);
    rerender(<SessionLedger {...props} sessions={[session]} query="absent" />);
    expect(screen.getByText("No sessions match that search")).toBeInTheDocument();
    rerender(<SessionLedger {...props} sessions={[]} query="" />);
    expect(screen.getByText("Your next session starts here")).toBeInTheDocument();
  });
});

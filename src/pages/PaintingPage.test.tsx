import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PaintingPage, RecipeDrawer } from "./PaintingPage";
import type { PaintRecipe } from "../types";
import { MemoryRouter } from "react-router-dom";

const mock = vi.hoisted(() => ({ save: vi.fn(), remove: vi.fn(), data: {} as Record<string, unknown[]> }));
vi.mock("../recipe-image", () => ({ prepareRecipeImage: vi.fn(async () => "data:image/jpeg;base64,/9j/2Q==") }));
vi.mock("dexie-react-hooks", () => ({ useLiveQuery: (read: () => unknown) => read() }));
vi.mock("../db", () => ({
  db: Object.fromEntries(["paintCompanies", "paints", "paintRecipes", "entries", "customCatalog"].map((key) => [key, { toArray: () => mock.data[key] ?? [] }])),
  saveRecord: mock.save, deleteRecords: mock.remove, getDataRevision: () => 7,
}));
const stamp = "2026-09-27T12:00:00.000Z";
const recipe: PaintRecipe = { id: "old", name: "Leather", modelIds: ["model"], factions: [], factionIds: [], createdAt: stamp, updatedAt: stamp,
  steps: [{ id: "base", area: "Boots", technique: "Basecoat", notes: "Thin brown" }, { id: "edge", area: "Edges", technique: "Drybrush" }] };
beforeEach(() => { vi.clearAllMocks(); mock.data = { paintRecipes: [recipe] }; mock.save.mockResolvedValue(undefined); });
afterEach(cleanup);

describe("recipe-first painting workspace", () => {
  it.each(["sold", "unlinked", "missing"])("requires a fresh selection when the linked model is %s", async reason => {
    const owned = { id: "current", name: "Guard", category: "miniature", ownership: "owned", hobbyStatus: "primed", quantity: 3 };
    mock.data.entries = [owned];
    if (reason !== "missing") mock.data.entries.push({ ...owned, id: "previous", name: "Scouts", ownership: reason === "sold" ? "sold" : "owned" });
    mock.data.paintRecipes = [{ ...recipe, modelIds: reason === "sold" ? ["previous", "current"] : ["current"] }];
    render(<PaintingPage recipeId={recipe.id} modelId="previous" onSelectRecipe={vi.fn()} />);
    fireEvent.click(screen.getAllByRole("button", { name: "Log session" })[0]);
    const editor = within(screen.getByRole("dialog"));
    await waitFor(() => expect(editor.getByText(/no longer available for this recipe/)).toBeVisible());
    const guard = editor.getByRole("checkbox", { name: /Guard/ });
    expect(guard).not.toBeChecked();
    expect(editor.getByRole("button", { name: "Log session" })).toBeDisabled();
    fireEvent.click(guard);
    expect(editor.getByRole("button", { name: "Log session" })).toBeEnabled();
  });

  it("brings the method into view when selecting a recipe below the fold on desktop", () => {
    mock.data.paintRecipes = [recipe, { ...recipe, id: "other", name: "Worn metal" }];
    render(<PaintingPage />);
    document.documentElement.scrollTop = 1500;
    fireEvent.click(screen.getByRole("button", { name: "Open recipe Worn metal" }));
    expect(screen.getByRole("article", { name: "Worn metal" })).toBeInTheDocument();
    expect(document.documentElement.scrollTop).toBe(0);
  });

  it("keeps recipe search focused when the last match disappears", () => {
    render(<PaintingPage />);
    const search = screen.getByRole("textbox", { name: "Search recipes" });
    search.focus();
    fireEvent.change(search, { target: { value: "no such recipe" } });
    expect(screen.getByText("No recipes match that search")).toBeInTheDocument();
    expect(search).toHaveFocus();
    fireEvent.change(search, { target: { value: "boots" } });
    expect(screen.getByRole("heading", { name: "Leather" })).toBeInTheDocument();
    expect(search).toHaveFocus();
  });

  it("finds Speedpaint by its secondary name and renders its three-colour library dot", () => {
    mock.data.paintCompanies = [{ id: "army", name: "Army Painter" }];
    mock.data.paints = [{ id: "blood", name: "Blood Red", companyId: "army", paintType: "Contrast / speedpaint", stock: "reference", quantity: 0 }];
    render(<PaintingPage />);
    fireEvent.click(screen.getByRole("tab", { name: /Paint library/ }));
    fireEvent.change(screen.getByRole("textbox", { name: "Search paints" }), { target: { value: "Strong Red" } });
    expect(screen.getByText("Blood Red")).toBeInTheDocument();
    expect(screen.getByText("Strong Red")).toBeInTheDocument();
    expect(screen.getByRole("img").style.backgroundImage).toContain("conic-gradient");
  });
  it("uploads an example photo into the draft, saves it, and supports removal", async () => {
    const { rerender } = render(<RecipeDrawer open recipe={recipe} paints={[]} companies={[]} entries={[]} catalog={[]} onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Details & links" }));
    fireEvent.change(screen.getByLabelText("Example image"), { target: { files: [new File(["photo"], "tanks.png", { type: "image/png" })] } });
    await waitFor(() => expect(screen.getByLabelText("Image description")).toBeInTheDocument());
    expect(mock.save).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText("Image description"), { target: { value: "Finished red tanks" } });
    fireEvent.click(screen.getByRole("button", { name: "Save recipe" }));
    await waitFor(() => expect(mock.save).toHaveBeenCalledOnce());
    const illustrated = mock.save.mock.calls[0][1];
    expect(illustrated.image).toEqual({ dataUrl: "data:image/jpeg;base64,/9j/2Q==", alt: "Finished red tanks" });
    rerender(<RecipeDrawer open recipe={{ ...illustrated, id: "illustrated" }} paints={[]} companies={[]} entries={[]} catalog={[]} onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Details & links" }));
    fireEvent.click(screen.getByRole("button", { name: "Remove image" }));
    fireEvent.click(screen.getByRole("button", { name: "Save recipe" }));
    await waitFor(() => expect(mock.save).toHaveBeenCalledTimes(2));
    expect(mock.save.mock.calls[1][1].image).toBeUndefined();
  });

  it("opens the existing paint library from Supplies", () => {
    render(<MemoryRouter initialEntries={["/supplies/paints"]}><PaintingPage paintLibrary /></MemoryRouter>);
    expect(screen.getByRole("heading", { name: "Supplies" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Paint library" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("button", { name: "Add paint" })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Paint library summary" })).toBeInTheDocument();
    expect(screen.queryByRole("tab", { name: /Recipes/ })).not.toBeInTheDocument();
  });

  it("defaults to recipes, keeps keyboard navigation and never queries sessions", () => {
    render(<PaintingPage />);
    expect(screen.getByRole("heading", { name: "Recipe book" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: /Recipes/ })).toHaveAttribute("aria-selected", "true");
    expect(screen.queryByRole("tab", { name: /Sessions/ })).not.toBeInTheDocument();
    fireEvent.keyDown(screen.getByRole("tab", { name: /Recipes/ }), { key: "ArrowRight" });
    expect(screen.getByRole("tab", { name: /Paint library/ })).toHaveFocus();
    expect(screen.getByRole("button", { name: "Add paint" })).toBeInTheDocument();
  });

  it("opens charts with keyboard navigation and keeps them separate from inventory actions", () => {
    render(<PaintingPage />);
    fireEvent.keyDown(screen.getByRole("tab", { name: /Recipes/ }), { key: "End" });
    expect(screen.getByRole("tab", { name: /Paint charts/ })).toHaveFocus();
    expect(screen.getByRole("tabpanel", { name: /Paint charts/ })).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("144 paints shown");
    expect(screen.queryByRole("button", { name: "New recipe" })).not.toBeInTheDocument();
    fireEvent.keyDown(screen.getByRole("tab", { name: /Paint charts/ }), { key: "ArrowLeft" });
    expect(screen.getByRole("tab", { name: /Paint library/ })).toHaveFocus();
    expect(screen.getByRole("button", { name: "Add paint" })).toBeInTheDocument();
    expect(mock.save).not.toHaveBeenCalled();
  });

  it("searches step instructions and linked models", () => {
    mock.data.entries = [{ id: "model", name: "Captain" }];
    render(<PaintingPage />);
    for (const term of ["Thin brown", "Captain"]) {
      fireEvent.change(screen.getByRole("textbox", { name: "Search recipes" }), { target: { value: term } });
      expect(screen.getByRole("heading", { name: "Leather" })).toBeInTheDocument();
    }
    fireEvent.change(screen.getByRole("textbox", { name: "Search recipes" }), { target: { value: "no match" } });
    expect(screen.getByText("No recipes match that search")).toBeInTheDocument();
  });

  it("copies into an unsaved draft with new IDs without overwriting the source or models", async () => {
    render(<PaintingPage />);
    fireEvent.click(screen.getByRole("button", { name: "Make a copy" }));
    expect(mock.save).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Recipe name")).toHaveValue("Leather (copy)");
    fireEvent.click(screen.getByRole("button", { name: "Save recipe" }));
    await waitFor(() => expect(mock.save).toHaveBeenCalledOnce());
    const [kind, saved, revision] = mock.save.mock.calls[0];
    expect(kind).toBe("paintRecipes"); expect(revision).toBe(7);
    expect(saved.id).not.toBe(recipe.id); expect(saved.modelIds).toEqual([]);
    expect(saved.steps.map((step: { id: string }) => step.id)).not.toEqual(recipe.steps.map((step) => step.id));
    expect(recipe.name).toBe("Leather");
  });

  it("preserves order, multiline instructions, mix-only steps and details across editor sections", async () => {
    render(<RecipeDrawer open recipe={recipe} paints={[]} companies={[]} entries={[]} catalog={[]} onClose={vi.fn()} />);
    fireEvent.click(screen.getAllByRole("button", { name: "Move step up" })[1]);
    fireEvent.click(screen.getByRole("button", { name: "Add another step" }));
    fireEvent.change(screen.getAllByLabelText("Mix / ratio")[2], { target: { value: "1:2 medium" } });
    fireEvent.change(screen.getAllByLabelText("Instructions")[0], { target: { value: "Light pressure\nRepeat once" } });
    fireEvent.change(screen.getAllByLabelText("Section tag (optional)")[0], { target: { value: " Red Armour " } });
    fireEvent.click(screen.getByRole("button", { name: "Details & links" }));
    fireEvent.change(screen.getByLabelText("Description"), { target: { value: "Reusable leather" } });
    fireEvent.click(screen.getByRole("button", { name: /^Steps$/ }));
    fireEvent.click(screen.getByRole("button", { name: "Save recipe" }));
    await waitFor(() => expect(mock.save).toHaveBeenCalledOnce());
    const saved = mock.save.mock.calls[0][1];
    expect(saved.steps.map((step: { area: string }) => step.area)).toEqual(["Edges", "Boots", ""]);
    expect(saved.steps[0].notes).toBe("Light pressure\nRepeat once");
    expect(saved.steps[0].section).toBe("Red Armour");
    expect(saved.steps[1].section).toBeUndefined();
    expect(saved.steps[2].mix).toBe("1:2 medium");
    expect(saved.description).toBe("Reusable leather"); expect(saved.modelIds).toEqual(["model"]);
  });

  it("leaves a rejected save open with a visible error", async () => {
    mock.save.mockRejectedValue(new Error("A newer version exists. Reload before saving."));
    render(<RecipeDrawer open recipe={recipe} paints={[]} companies={[]} entries={[]} catalog={[]} onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Save recipe" }));
    await waitFor(() => expect(within(screen.getByRole("dialog")).getByRole("alert")).toHaveTextContent("A newer version exists"));
  });
});

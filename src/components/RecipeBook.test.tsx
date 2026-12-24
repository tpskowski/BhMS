import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { RecipeBook } from "./RecipeBook";
import { RecipeProgressProvider } from "./RecipeProgress";
import type { Paint, PaintCompany, PaintRecipe } from "../types";

const stamp = "2026-09-27T12:00:00.000Z";
const company: PaintCompany = { id: "maker", name: "Paint maker", source: "user", createdAt: stamp, updatedAt: stamp };
const paint: Paint = { id: "red", name: "Warm red", companyId: company.id, productCode: "001", stock: "reference", quantity: 0, createdAt: stamp, updatedAt: stamp };
const recipe: PaintRecipe = { id: "armour", name: "Red armour", description: "A reusable scheme", modelIds: [], factions: [], factionIds: [], createdAt: stamp, updatedAt: stamp,
  steps: [{ id: "one", area: "Armour", technique: "Basecoat", paintId: paint.id, mix: "2:1 with water", notes: "Apply two thin coats.\nLet each dry." },
    { id: "two", area: "Edges", technique: "Edge highlight", paintId: paint.id }] };
function props() { return { recipes: [recipe], paints: [paint], companies: [company], entries: [], catalog: [], hasRecipes: true,
  onNew: vi.fn(), onEdit: vi.fn(), onCopy: vi.fn(), onDelete: vi.fn() }; }
afterEach(cleanup);

describe("recipe book", () => {
  it.each([
    { area: "Cloak" }, { technique: "Glaze" }, { section: "Cloth" },
    { notes: "Repaint the surface." }, { mix: "4:1" }, { paintId: undefined }
  ])("clears only changed steps for every model after editing %o", patch => {
    const view = (modelId: string, scheme: PaintRecipe) =>
      <RecipeProgressProvider><RecipeBook {...props()} recipes={[scheme]} modelId={modelId} /></RecipeProgressProvider>;
    const { rerender } = render(view("one", recipe));
    fireEvent.click(screen.getByRole("button", { name: /Step 1,/ }));
    fireEvent.click(screen.getByRole("button", { name: /Step 2,/ }));
    rerender(view("two", recipe));
    fireEvent.click(screen.getByRole("button", { name: /Step 1,/ }));
    const edited = { ...recipe, steps: [{ ...recipe.steps[0], ...patch }, { ...recipe.steps[1] }] };
    rerender(view("two", edited));
    expect(screen.getByText("0 of 2 steps")).toBeVisible();
    rerender(view("one", edited));
    expect(screen.getByRole("button", { name: /Step 1,/ })).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByRole("button", { name: /Step 2,/ })).toHaveAttribute("aria-pressed", "true");
    rerender(view("one", { ...recipe, name: "Renamed", steps: [...recipe.steps].reverse() }));
    expect(screen.getByRole("button", { name: "Step 1, Edges" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "Step 2, Armour" })).toHaveAttribute("aria-pressed", "false");
  });

  it("tracks the current step by model without changing or logging the recipe", () => {
    const options = props();
    const onLog = vi.fn();
    const { rerender } = render(<RecipeBook {...options} modelId="one" onLog={onLog} />);
    const first = screen.getByRole("button", { name: "Step 1, Armour" });
    expect(screen.getByRole("region", { name: "Recipe method" })).toHaveTextContent("Reference only");
    fireEvent.click(first);
    expect(first).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText("1 of 2 steps")).toBeVisible();
    expect(screen.getByRole("button", { name: "Step 2, Edges" }).closest("li")).toHaveClass("current");
    rerender(<RecipeBook {...options} modelId="two" onLog={onLog} />);
    expect(screen.getByText("0 of 2 steps")).toBeVisible();
    rerender(<RecipeBook {...options} modelId="one" onLog={onLog} />);
    fireEvent.click(screen.getByRole("button", { name: "Reset steps" }));
    expect(first).toHaveAttribute("aria-pressed", "false");
    expect(options.onEdit).not.toHaveBeenCalled();
    expect(onLog).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Log session" }));
    expect(onLog).toHaveBeenCalledWith(recipe);
  });

  it("shows a browse thumbnail and an expandable example without hiding the method", () => {
    const illustrated = { ...recipe, image: { dataUrl: "data:image/jpeg;base64,/9j/2Q==", alt: "Finished red tanks" } };
    const showModal = vi.fn();
    const close = vi.fn();
    const { container } = render(<RecipeBook {...props()} recipes={[illustrated]} />);
    const dialog = container.querySelector("dialog")!;
    dialog.showModal = showModal;
    dialog.close = close;
    expect(within(screen.getByRole("navigation", { name: "Saved recipes" })).getByRole("button", { name: `Open recipe ${recipe.name}` }).querySelector("img")).toHaveAttribute("src", illustrated.image.dataUrl);
    fireEvent.click(screen.getByRole("button", { name: "Enlarge example image" }));
    expect(showModal).toHaveBeenCalledOnce();
    expect(screen.getByRole("region", { name: "Recipe method" })).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: "Close example image", hidden: true }));
    expect(close).toHaveBeenCalledOnce();
  });

  it("groups only consecutive tagged steps and keeps global numbering across ungrouped steps", () => {
    const labels = ["Red Armour", "Red Armour", "Red Armour", "Red Armour", undefined, "Black", "Red Armour"];
    const tagged = { ...recipe, steps: labels.map((section, index) => ({ id: String(index), area: section ?? "Detail", technique: "Layer", section, notes: `Instruction ${index + 1}` })) };
    const { container } = render(<RecipeBook {...props()} recipes={[tagged]} />);
    const method = within(screen.getByRole("region", { name: "Recipe method" }));
    const redGroups = method.getAllByRole("group", { name: "Red Armour" });
    expect(redGroups).toHaveLength(2);
    expect(within(redGroups[0]).getAllByRole("listitem")).toHaveLength(4);
    expect(within(redGroups[1]).getAllByRole("listitem")).toHaveLength(1);
    expect(method.getAllByRole("listitem").map(item => item.getAttribute("value"))).toEqual(["1", "2", "3", "4", "5", "6", "7"]);
    expect(container.querySelectorAll(".recipe-section-tag")).toHaveLength(3);
    expect(method.queryByRole("heading", { name: "Red Armour" })).not.toBeInTheDocument();
    expect(method.getByRole("heading", { name: "Detail" })).toBeInTheDocument();
  });

  it("opens the method without dates, time tracking or an edit form", () => {
    render(<RecipeBook {...props()} />);
    expect(screen.getByRole("heading", { name: "Red armour" })).toBeInTheDocument();
    const method = screen.getByRole("region", { name: "Recipe method" });
    expect(within(method).getAllByRole("listitem")).toHaveLength(2);
    expect(within(method).getByText("2:1 with water")).toBeInTheDocument();
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    expect(screen.queryByText(/Log session/)).not.toBeInTheDocument();
  });

  it("deduplicates linked paints and supports reference-only ingredients", () => {
    render(<RecipeBook {...props()} />);
    fireEvent.click(screen.getByRole("button", { name: "Paints 1" }));
    const list = screen.getByRole("region", { name: "Recipe paints" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(1);
    expect(within(list).getByRole("heading", { name: "Paint maker" })).toBeInTheDocument();
    expect(within(list).getByText("Reference only")).toBeInTheDocument();
    expect(within(list).getByText("001")).toBeInTheDocument();
  });

  it("selects another recipe and recovers when search removes the selection", () => {
    const options = props();
    const other = { ...recipe, id: "other", name: "Blue armour" };
    const { rerender } = render(<RecipeBook {...options} recipes={[recipe, other]} />);
    fireEvent.click(screen.getByRole("button", { name: "Open recipe Blue armour" }));
    expect(screen.getByRole("heading", { name: "Blue armour" })).toBeInTheDocument();
    rerender(<RecipeBook {...options} />);
    expect(screen.getByRole("heading", { name: "Red armour" })).toBeInTheDocument();
  });

  it("only invokes explicit edit, copy and delete actions", () => {
    const options = props(); render(<RecipeBook {...options} />);
    expect(options.onCopy).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Edit recipe" }));
    fireEvent.click(screen.getByRole("button", { name: "Make a copy" }));
    fireEvent.click(screen.getByRole("button", { name: "Delete Red armour" }));
    for (const handler of [options.onEdit, options.onCopy, options.onDelete]) expect(handler).toHaveBeenCalledWith(recipe);
  });

  it("explains empty searches and missing paint references without hiding steps", () => {
    const options = props();
    const { rerender } = render(<RecipeBook {...options} paints={[]} />);
    expect(screen.getAllByText(/Linked paint is unavailable/)).toHaveLength(2);
    rerender(<RecipeBook {...options} recipes={[]} />);
    expect(screen.getByText("No recipes match that search")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Write a recipe" }));
    expect(options.onNew).toHaveBeenCalledOnce();
  });
});

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CollectionStackRows } from "./CollectionStackRows";
import { stackEntries } from "../entry-stacks";
import type { CollectionEntry } from "../types";

afterEach(cleanup);
const stamp = "2026-09-27T12:00:00.000Z";
const first: CollectionEntry = { id: "one", name: "Trooper", category: "miniature", ownership: "owned", hobbyStatus: "primed", quantity: 2,
  acquiredAt: "2025-01-01", paid: 10, createdAt: stamp, updatedAt: stamp, legacy: { sheet: "Collection", row: 2 } };
const second = { ...first, id: "two", acquiredAt: "2026-01-01", legacy: { sheet: "Collection", row: 3 } };

describe("collection stack controls", () => {
  it.each([
    { quantity: 4 as const, count: 2, models: "4(8)" },
    { quantity: 4 as const, count: 1, models: "4(4)" },
    { quantity: 0 as const, count: 2, models: "0(0)" },
    { quantity: "?" as const, count: 2, models: "?(?)" },
  ])("shows wishlist #=$count and Models=$models without a records badge", ({ quantity, count, models }) => {
    const entries = Array.from({ length: count }, (_, index) => ({ ...first, id: `wish-${index}`, ownership: "wishlist" as const, quantity }));
    const onEdit = vi.fn();
    const { container } = render(<table><tbody><CollectionStackRows stack={stackEntries(entries)[0]} wishlist onEdit={onEdit} onStatus={vi.fn()} /></tbody></table>);
    expect(container.querySelector('td[data-label="#"]')).toHaveTextContent(String(count));
    expect(container.querySelector('td[data-label="Models"]')).toHaveTextContent(models);
    expect(container.querySelector(".stack-count")).not.toBeInTheDocument();
    expect(screen.getAllByRole("cell")).toHaveLength(7);
    if (count > 1) {
      fireEvent.click(screen.getByRole("button", { name: "Expand Trooper records" }));
      expect(container.querySelector(".stack-detail-row td")).toHaveAttribute("colspan", "7");
      fireEvent.click(screen.getByRole("button", { name: "Edit Trooper record 2" }));
      expect(onEdit).toHaveBeenCalledExactlyOnceWith(entries[1]);
    }
  });

  it("shows unknown quantities as ? instead of the statistical zero", () => {
    const unknown: CollectionEntry = { ...first, quantity: "?" };
    render(<table><tbody><CollectionStackRows stack={stackEntries([unknown, { ...unknown, id: "two" }])[0]} wishlist={false} onEdit={vi.fn()} onStatus={vi.fn()} /></tbody></table>);
    expect(screen.getByTitle("Unknown quantity; counts as 0 in statistics")).toHaveTextContent("?");
    fireEvent.click(screen.getByRole("button", { name: "Expand Trooper records" }));
    expect(screen.getAllByText("Qty ?")).toHaveLength(2);
  });

  it("shows combined totals and various dates, expands, and edits only an original member", () => {
    const onEdit = vi.fn(), onStatus = vi.fn();
    render(<table><tbody><CollectionStackRows stack={stackEntries([first, second])[0]} wishlist={false} onEdit={onEdit} onStatus={onStatus} /></tbody></table>);
    expect(screen.getByRole("button", { name: /Trooper 2 records/ })).toBeInTheDocument();
    expect(screen.queryByText(/Acquired: Various/)).not.toBeInTheDocument();
    expect(screen.queryByText(/\$/)).not.toBeInTheDocument();
    expect(screen.getByText("4")).toBeInTheDocument();
    expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Expand Trooper records" }));
    expect(screen.getByRole("button", { name: "Collapse Trooper records" })).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("Acquired: Various · Painted: —")).toBeInTheDocument();
    expect(screen.getByText("Collection · row 3")).toBeInTheDocument();
    expect(screen.getAllByText(/Paid: \$10.00/)).toHaveLength(2);
    fireEvent.click(screen.getByRole("button", { name: "Edit Trooper record 2" }));
    expect(onEdit).toHaveBeenCalledExactlyOnceWith(second);
    expect(onStatus).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Collapse Trooper records" }));
    expect(screen.queryByText("Collection · row 3")).not.toBeInTheDocument();
  });

  it("retains single-record editing/status controls and wishlist treatment", () => {
    const onEdit = vi.fn(), onStatus = vi.fn();
    const { rerender } = render(<table><tbody><CollectionStackRows stack={stackEntries([first])[0]} wishlist={false} onEdit={onEdit} onStatus={onStatus} /></tbody></table>);
    fireEvent.change(screen.getByRole("combobox", { name: "Status for Trooper" }), { target: { value: "painted" } });
    expect(onStatus).toHaveBeenCalledExactlyOnceWith(first, "painted");
    fireEvent.click(screen.getByRole("button", { name: "Edit Trooper" }));
    expect(onEdit).toHaveBeenCalledExactlyOnceWith(first);
    rerender(<table><tbody><CollectionStackRows stack={stackEntries([first, second])[0]} wishlist onEdit={onEdit} onStatus={onStatus} /></tbody></table>);
    expect(within(screen.getAllByRole("row")[0]).getByText("Wishlist")).toBeInTheDocument();
    expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
  });
});

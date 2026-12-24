import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EntryDrawer } from "./EntryDrawer";
import type { CollectionEntry } from "../types";

const mock = vi.hoisted(() => ({ save: vi.fn() }));
vi.mock("dexie-react-hooks", () => ({ useLiveQuery: (read: () => unknown) => read() }));
vi.mock("../db", () => ({ db: { customCatalog: { toArray: () => [] } }, saveEntry: mock.save, getDataRevision: () => 4 }));
afterEach(cleanup);
beforeEach(() => { vi.clearAllMocks(); mock.save.mockResolvedValue(undefined); });
const stamp = "2026-10-08T12:00:00.000Z";
const miniature: CollectionEntry = { id: "one", name: "Terminators", category: "miniature", ownership: "owned", hobbyStatus: "assembled", quantity: 5, createdAt: stamp, updatedAt: stamp };

describe("boxed set label", () => {
  it("saves a trimmed set name and removes the optional label when cleared", async () => {
    const { rerender } = render(<EntryDrawer open entry={miniature} defaultOwnership="owned" onClose={vi.fn()} />);
    fireEvent.change(screen.getByLabelText("Boxed Set (optional)"), { target: { value: " Leviathan " } });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(mock.save).toHaveBeenCalledWith(expect.objectContaining({ boxedSet: "Leviathan" }), 4));
    rerender(<EntryDrawer open entry={{ ...miniature, id: "two", boxedSet: "Leviathan" }} defaultOwnership="owned" onClose={vi.fn()} />);
    expect(screen.getByLabelText("Boxed Set (optional)")).toHaveValue("Leviathan");
    fireEvent.change(screen.getByLabelText("Boxed Set (optional)"), { target: { value: "  " } });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(mock.save).toHaveBeenLastCalledWith(expect.objectContaining({ boxedSet: undefined }), 4));
  });

  it("offers the field for miniatures and terrain and retains its draft through category changes", () => {
    render(<EntryDrawer open defaultCategory="accessory" defaultOwnership="owned" onClose={vi.fn()} />);
    expect(screen.queryByLabelText("Boxed Set (optional)")).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Category"), { target: { value: "terrain" } });
    fireEvent.change(screen.getByLabelText("Boxed Set (optional)"), { target: { value: "Starter set" } });
    fireEvent.change(screen.getByLabelText("Category"), { target: { value: "miniature" } });
    expect(screen.getByLabelText("Boxed Set (optional)")).toHaveValue("Starter set");
  });
});

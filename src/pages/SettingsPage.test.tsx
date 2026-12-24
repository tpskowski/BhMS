import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SettingsPage } from "./SettingsPage";

const mocks = vi.hoisted(() => ({ prepare: vi.fn(), commit: vi.fn(), restore: vi.fn(), reset: vi.fn(), backup: vi.fn() }));
vi.mock("dexie-react-hooks", () => ({ useLiveQuery: (_query: unknown, _deps: unknown, fallback: unknown) => fallback }));
vi.mock("../auth", () => ({ useAuth: () => ({ user: { id: "test-member", username: "painter", role: "member" }, logout: vi.fn() }) }));
vi.mock("../db", () => ({ db: {}, getDataRevision: () => 3, restoreBackup: mocks.restore, resetAccountData: mocks.reset, createBackup: mocks.backup }));
vi.mock("../importer", () => ({ prepareCollectionFile: mocks.prepare, commitCollectionImport: mocks.commit }));

beforeEach(() => {
  vi.clearAllMocks();
  mocks.prepare.mockResolvedValue({ entries: [{ id: "one" }, { id: "duplicate" }], errors: ["CSV, row 4: quantity must not be negative"], duplicateIds: ["duplicate"], sourceDuplicateIds: ["duplicate"],
    revision: 3, summary: { imported: 3, skipped: 0, bySheet: { CSV: 3 }, warnings: [] } });
  mocks.commit.mockResolvedValue({ imported: 1, skipped: 2, bySheet: { CSV: 1 }, warnings: [] });
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("backup size and recovery", () => {
  it("warns before offering a large export and never reports a cancelled download", async () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    // String length fits the limit, UTF-8 bytes do not.
    mocks.backup.mockResolvedValueOnce(new Blob(["é".repeat(13 * 1024 * 1024)]));
    render(<SettingsPage />);
    fireEvent.click(screen.getByRole("button", { name: "Download backup" }));
    await screen.findByText(/bhms restore-json/);
    expect(confirm).toHaveBeenCalledWith(expect.stringContaining("25 MiB"));
    expect(click).not.toHaveBeenCalled();
    expect(screen.queryByText(/download started/i)).not.toBeInTheDocument();
  });

  it("directs large files to the operator and warns before a destructive reset", async () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    const result = render(<SettingsPage />);
    const input = result.container.querySelector('input[accept^="application/json"]')!;
    fireEvent.change(input, { target: { files: [{ size: 25 * 1024 * 1024 + 1 }] } });
    await screen.findByText(/bhms restore-json/);
    expect(mocks.restore).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Remove all records" }));
    expect(confirm).toHaveBeenCalledWith(expect.stringContaining("verified backup"));
    expect(mocks.reset).not.toHaveBeenCalled();
  });
});

it("cancels spreadsheet parsing without previewing or saving records", async () => {
  mocks.prepare.mockImplementationOnce((_file: File, signal: AbortSignal) => new Promise((_resolve, reject) => {
    signal.addEventListener("abort", () => reject(new Error("Cancelled")), { once: true });
  }));
  const result = render(<SettingsPage />);
  const input = result.container.querySelector('input[type="file"][accept^=".xlsx"]')!;
  fireEvent.change(input, { target: { files: [new File(["Name"], "test.csv")] } });
  fireEvent.click(screen.getByRole("button", { name: "Cancel import" }));
  expect(await screen.findByRole("button", { name: "Choose file" })).toBeEnabled();
  expect(screen.queryByRole("region", { name: "Import preview" })).toBeNull();
  expect(mocks.commit).not.toHaveBeenCalled();
});

async function chooseImport() {
  const result = render(<SettingsPage />);
  const input = result.container.querySelector('input[type="file"][accept^=".xlsx"]')!;
  fireEvent.change(input, { target: { files: [new File(["Name,Quantity\nTrooper,1"], "test.csv", { type: "text/csv" })] } });
  await screen.findByRole("region", { name: "Import preview" });
  return result;
}

describe("import review screen", () => {
  it("does not save until confirmed, skips duplicates by default, and shows row errors", async () => {
    await chooseImport();
    expect(mocks.commit).not.toHaveBeenCalled();
    expect(screen.getByText(/2 valid rows/)).toHaveTextContent("1 invalid rows · 1 repeated rows within this file (preserved) · 1 rows already represented in your account");
    expect(screen.getByRole("button", { name: "Import 1 row" })).toBeEnabled();
    fireEvent.click(screen.getByText("Row errors (1)"));
    expect(screen.getByText(/CSV, row 4/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Import 1 row" }));
    await screen.findByText("Import saved to your account.");
    expect(mocks.commit).toHaveBeenCalledWith(expect.objectContaining({ revision: 3 }), false);
    expect(screen.queryByRole("region", { name: "Import preview" })).not.toBeInTheDocument();
  });

  it("lets the user deliberately include duplicates", async () => {
    await chooseImport();
    fireEvent.click(screen.getByRole("checkbox", { name: "Also import rows already represented in my account" }));
    fireEvent.click(screen.getByRole("button", { name: "Import 2 rows" }));
    await screen.findByText("Import saved to your account.");
    expect(mocks.commit).toHaveBeenCalledWith(expect.anything(), true);
  });

  it("retains the preview after a conflict rather than displaying success", async () => {
    mocks.commit.mockRejectedValueOnce(new Error("Account changed. Reload before importing."));
    await chooseImport();
    fireEvent.click(screen.getByRole("button", { name: "Import 1 row" }));
    await screen.findByText("Account changed. Reload before importing.");
    expect(screen.getByRole("region", { name: "Import preview" })).toBeInTheDocument();
    expect(screen.queryByText("Import saved to your account.")).not.toBeInTheDocument();
  });

  it("preserves source duplicates by default when the account has no matching rows", async () => {
    mocks.prepare.mockResolvedValueOnce({ entries: [{ id: "one" }, { id: "two" }], errors: [], duplicateIds: [], sourceDuplicateIds: ["two"],
      revision: 3, summary: { imported: 2, skipped: 0, bySheet: { CSV: 2 }, warnings: [] } });
    await chooseImport();
    expect(screen.getByText(/2 valid rows/)).toHaveTextContent("1 repeated rows within this file (preserved)");
    fireEvent.click(screen.getByRole("button", { name: "Import 2 rows" }));
    await screen.findByText("Import saved to your account.");
    expect(mocks.commit).toHaveBeenCalledWith(expect.anything(), false);
  });
});

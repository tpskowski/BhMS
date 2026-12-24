import readExcelFile from "read-excel-file/universal";
import { checkedWorkbook } from "./workbookLimits";
import { rowLimit, columnLimit, cellLimit, textLimit } from "./importLimits";
import { entryCategories, hobbyStatuses, ownershipStates } from "./types";
import type {
  CollectionEntry,
  EntryCategory,
  HobbyStatus,
  ImportSummary,
  OwnershipState,
} from "./types";

type Cell = string | number | boolean | Date | null | undefined;

interface SheetRule {
  category: EntryCategory;
  ownership: OwnershipState;
}

const sheetRules: Record<string, SheetRule> = {
  Collection: { category: "miniature", ownership: "owned" },
  Terrain: { category: "terrain", ownership: "owned" },
  "Accessories and Books": { category: "accessory", ownership: "owned" },
  "Board Games": { category: "board-game", ownership: "owned" },
  Supplies: { category: "supply", ownership: "owned" },
  Wishlist: { category: "miniature", ownership: "wishlist" },
};

function text(value: Cell): string | undefined {
  if (value === null || value === undefined) return undefined;
  const normalized = String(value).trim();
  return normalized || undefined;
}

function number(value: Cell): number | undefined {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string") {
    if (!value.trim()) return undefined;
    const parsed = Number(value.replace(/[$,]/g, ""));
    if (Number.isFinite(parsed)) return parsed;
  }
  return undefined;
}

function collectionQuantity(value: Cell, hasColumn: boolean): CollectionEntry["quantity"] {
  if (!hasColumn) return 1;
  const raw = text(value);
  if (!raw || raw === "?" || raw === "-") return "?";
  // Unexpected text must fail validation, not silently invent a quantity.
  return number(value) ?? Number.NaN;
}

function excelDate(value: Cell): string | undefined {
  if (value instanceof Date && !Number.isNaN(value.valueOf())) {
    return value.toISOString().slice(0, 10);
  }
  if (typeof value === "number") {
    const decoded = new Date(Math.round((value - 25569) * 86400 * 1000));
    if (!Number.isNaN(decoded.valueOf())) return decoded.toISOString().slice(0, 10);
  }
  const raw = text(value);
  if (!raw) return undefined;
  const short = raw.match(/^(\d{2})[-/](\d{2})[-/](\d{2})$/);
  if (short) return `20${short[1]}-${short[2]}-${short[3]}`;
  const iso = raw.match(/^(\d{4})[-/](\d{2})[-/](\d{2})(?:T|$)/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  // Keep invalid supplied values visible to validation rather than losing dates.
  return raw;
}

export function mapLegacyStatus(value: Cell, defaultOwnership: OwnershipState) {
  const raw = text(value)?.toLowerCase();
  let ownership = defaultOwnership;
  let hobbyStatus: HobbyStatus = "unknown";
  if (!raw) return { ownership, hobbyStatus };

  if (raw.includes("sold")) ownership = "sold";
  if (raw.includes("preorder")) ownership = "preordered";
  if (raw.includes("unassembled")) hobbyStatus = "unassembled";
  else if (raw === "assembled") hobbyStatus = "assembled";
  else if (raw === "primed") hobbyStatus = "primed";
  else if (raw === "wip") hobbyStatus = "wip";
  else if (raw.includes("painted")) hobbyStatus = raw.includes("prepainted") ? "prepainted" : "painted";
  else if (raw.includes("strip")) hobbyStatus = "to-strip";
  else if (raw.includes("commission")) hobbyStatus = "commissioned";

  return { ownership, hobbyStatus };
}

function headerIndex(headers: Cell[]) {
  const index = new Map<string, number>();
  headers.forEach((value, position) => {
    const normalized = text(value)?.toLowerCase();
    if (normalized) index.set(normalized, position);
  });
  return index;
}

function valueAt(row: Cell[], indexes: Map<string, number>, ...names: string[]) {
  for (const name of names) {
    const index = indexes.get(name.toLowerCase());
    if (index !== undefined) return row[index];
  }
  return undefined;
}

function canonicalKey(value: Cell) {
  return text(value)?.toLowerCase().replace(/[^a-z0-9#]/g, "");
}

function canonicalHeaderIndex(headers: Cell[]) {
  const index = new Map<string, number>();
  headers.forEach((value, position) => {
    const normalized = canonicalKey(value);
    if (normalized) index.set(normalized, position);
  });
  return index;
}

function canonicalValueAt(row: Cell[], indexes: Map<string, number>, ...names: string[]) {
  for (const name of names) {
    const index = indexes.get(name.toLowerCase().replace(/[^a-z0-9#]/g, ""));
    if (index !== undefined) return row[index];
  }
  return undefined;
}

function parseCategory(value: Cell): EntryCategory {
  const normalized = text(value)?.toLowerCase().replaceAll("_", "-").replaceAll(" ", "-");
  if (normalized === "boardgame") return "board-game";
  if (normalized === "accessories" || normalized === "book" || normalized === "books") return "accessory";
  return entryCategories.includes(normalized as EntryCategory) ? normalized as EntryCategory : "miniature";
}

function parseOwnership(value: Cell): OwnershipState {
  const normalized = text(value)?.toLowerCase();
  return ownershipStates.includes(normalized as OwnershipState) ? normalized as OwnershipState : "owned";
}

function parseHobbyStatus(value: Cell): HobbyStatus {
  const normalized = text(value)?.toLowerCase().replaceAll("_", "-").replaceAll(" ", "-");
  if (normalized === "work-in-progress") return "wip";
  return hobbyStatuses.includes(normalized as HobbyStatus) ? normalized as HobbyStatus : "unknown";
}

export function parseCanonicalRows(
  rows: Cell[][],
  fileName: string,
  sourceLabel: string,
): { entries: CollectionEntry[]; summary: ImportSummary } {
  if (rows.length < 2) throw new Error("The import file must include a header row and at least one data row.");
  const indexes = canonicalHeaderIndex(rows[0]);
  if (!indexes.has("name")) throw new Error("The import file is missing the required Name column.");

  const entries: CollectionEntry[] = [];
  const warnings: string[] = [];
  let skipped = 0;
  let unnamed = 0;
  let unknownQuantities = 0;

  for (let rowIndex = 1; rowIndex < rows.length; rowIndex += 1) {
    const row = rows[rowIndex];
    if (!row.some((cell) => text(cell))) continue;
    const importedName = text(canonicalValueAt(row, indexes, "Name"));
    const name = importedName ?? `[Unnamed record — row ${rowIndex + 1}]`;
    if (!importedName) unnamed += 1;
    const quantityValue = canonicalValueAt(row, indexes, "Quantity", "#");
    const quantity = collectionQuantity(quantityValue, indexes.has("quantity") || indexes.has("#"));
    if (quantity === "?") unknownQuantities += 1;
    const now = new Date().toISOString();
    entries.push({
      id: crypto.randomUUID(),
      name,
      category: parseCategory(canonicalValueAt(row, indexes, "Category")),
      ownership: parseOwnership(canonicalValueAt(row, indexes, "Ownership")),
      quantity,
      unitScore: number(canonicalValueAt(row, indexes, "Unit Strength", "US")),
      manufacturer: text(canonicalValueAt(row, indexes, "Manufacturer", "Make")),
      gameSystem: text(canonicalValueAt(row, indexes, "Game System", "Game", "System")),
      faction: text(canonicalValueAt(row, indexes, "Faction")),
      material: text(canonicalValueAt(row, indexes, "Material")),
      itemType: text(canonicalValueAt(row, indexes, "Item Type", "Type")),
      loadout: text(canonicalValueAt(row, indexes, "Loadout")),
      hobbyStatus: parseHobbyStatus(canonicalValueAt(row, indexes, "Hobby Status", "Status")),
      acquiredAt: excelDate(canonicalValueAt(row, indexes, "Acquired", "Aquired")),
      paintedAt: excelDate(canonicalValueAt(row, indexes, "Painted")),
      msrp: number(canonicalValueAt(row, indexes, "MSRP")),
      paid: number(canonicalValueAt(row, indexes, "Paid")),
      notes: text(canonicalValueAt(row, indexes, "Notes")),
      storage: text(canonicalValueAt(row, indexes, "Storage")),
      seller: text(canonicalValueAt(row, indexes, "Seller")),
      legacy: {
        workbook: fileName,
        sheet: sourceLabel,
        row: rowIndex + 1,
        status: text(canonicalValueAt(row, indexes, "Hobby Status", "Status")),
      },
      createdAt: now,
      updatedAt: now,
    });
  }

  if (unnamed) warnings.push(`${unnamed} populated row${unnamed === 1 ? "" : "s"} had no name and received a review label.`);
  if (unknownQuantities) warnings.push(`${sourceLabel}: ${unknownQuantities} rows have unknown quantities (?). They remain separate records and count as 0 in model statistics.`);
  if (!entries.length) throw new Error("No populated collection rows were found in this file.");
  return {
    entries,
    summary: { imported: entries.length, skipped, bySheet: { [sourceLabel]: entries.length }, warnings },
  };
}

export function parseCsvRows(source: string): Cell[][] {
  const input = source.replace(/^\uFEFF/, "");
  const rows: Cell[][] = [];
  let row: Cell[] = [];
  let cell = "";
  let quoted = false;
  let cells = 0;
  const finishCell = () => {
    if (++cells > cellLimit || row.length >= columnLimit || rows.length >= rowLimit) {
      throw new Error("CSV exceeds 50,001 rows, 256 columns or 1,500,000 cells.");
    }
    row.push(cell);
    cell = "";
  };

  for (let index = 0; index < input.length; index += 1) {
    if (cell.length > textLimit) throw new Error("CSV cell exceeds 32,767 characters.");
    const character = input[index];
    if (quoted) {
      if (character === '"' && input[index + 1] === '"') {
        cell += '"';
        index += 1;
      } else if (character === '"') {
        quoted = false;
      } else {
        cell += character;
      }
    } else if (character === '"' && cell === "") {
      quoted = true;
    } else if (character === ",") {
      finishCell();
    } else if (character === "\n" || character === "\r") {
      if (character === "\r" && input[index + 1] === "\n") index += 1;
      finishCell();
      rows.push(row);
      row = [];
    } else {
      cell += character;
    }
  }
  if (cell.length > textLimit) throw new Error("CSV cell exceeds 32,767 characters.");
  if (cell || row.length) {
    finishCell();
    rows.push(row);
  }
  return rows;
}

export async function parseWorkbook(
  input: ArrayBuffer,
  fileName: string,
): Promise<{ entries: CollectionEntry[]; summary: ImportSummary }> {
  const sheets = await readExcelFile(checkedWorkbook(input));
  // Shared strings can appear many times while taking little XML space.
  let characters = 0;
  for (const sheet of sheets) {
    for (const row of sheet.data) {
      for (const cell of row) {
        if (typeof cell !== "string") continue;
        characters += cell.length;
        if (cell.length > textLimit || characters > 25_000_000) {
          throw new Error("Workbook contains too much cell text.");
        }
      }
    }
  }
  const canonicalSheet = sheets.find(({ sheet }) => sheet === "Import");
  if (canonicalSheet) return parseCanonicalRows(canonicalSheet.data as Cell[][], fileName, "Import");

  const entries: CollectionEntry[] = [];
  const bySheet: Record<string, number> = {};
  const warnings: string[] = [];
  let skipped = 0;

  for (const [sheetName, rule] of Object.entries(sheetRules)) {
    const sheet = sheets.find(({ sheet: candidateName }) => candidateName === sheetName);
    if (!sheet) {
      warnings.push(`Sheet “${sheetName}” was not found.`);
      continue;
    }
    const rows = sheet.data as Cell[][];
    if (rows.length < 2) continue;
    const indexes = headerIndex(rows[0]);
    let importedForSheet = 0;
    let unnamedForSheet = 0;
    let unknownQuantities = 0;

    for (let rowIndex = 1; rowIndex < rows.length; rowIndex += 1) {
      const row = rows[rowIndex];
      const populated = row.some((cell) => text(cell));
      if (!populated) {
        continue;
      }
      const name = text(row[0]) ?? `[Unnamed ${rule.category} — row ${rowIndex + 1}]`;
      if (!text(row[0])) unnamedForSheet += 1;

      const legacyStatus = valueAt(row, indexes, "status");
      const quantityValue = valueAt(row, indexes, "#");
      const quantity = collectionQuantity(quantityValue, indexes.has("#"));
      if (quantity === "?") unknownQuantities += 1;
      const mappedStatus = mapLegacyStatus(legacyStatus, rule.ownership);
      const receipt = text(valueAt(row, indexes, "receipt"));
      const now = new Date().toISOString();
      entries.push({
        id: crypto.randomUUID(),
        name,
        category: rule.category,
        ownership: mappedStatus.ownership,
        quantity,
        unitScore: number(valueAt(row, indexes, "us")),
        manufacturer: text(valueAt(row, indexes, "make")),
        gameSystem: text(valueAt(row, indexes, "game", "system")),
        faction: text(valueAt(row, indexes, "faction")),
        material: text(valueAt(row, indexes, "material")),
        itemType: text(valueAt(row, indexes, "type")),
        loadout: text(valueAt(row, indexes, "loadout")),
        hobbyStatus: mappedStatus.hobbyStatus,
        acquiredAt: excelDate(valueAt(row, indexes, "aquired", "acquired")),
        paintedAt: excelDate(valueAt(row, indexes, "painted")),
        msrp: number(valueAt(row, indexes, "msrp")),
        paid: number(valueAt(row, indexes, "paid")),
        notes: text(valueAt(row, indexes, "notes")),
        storage: text(valueAt(row, indexes, "storage")),
        seller: receipt?.startsWith("http") ? undefined : receipt,
        legacy: {
          workbook: fileName,
          sheet: sheetName,
          row: rowIndex + 1,
          status: text(legacyStatus),
        },
        createdAt: now,
        updatedAt: now,
      });
      importedForSheet += 1;
    }
    bySheet[sheetName] = importedForSheet;
    if (unknownQuantities) warnings.push(`${sheetName}: ${unknownQuantities} rows have unknown quantities (?). They remain separate records and count as 0 in model statistics.`);
    if (unnamedForSheet) {
      warnings.push(`${unnamedForSheet} populated ${sheetName} row${unnamedForSheet === 1 ? "" : "s"} had no name and received a review label.`);
    }
  }

  const ignored = sheets.filter(({ sheet }) => !sheetRules[sheet]);
  if (ignored.length) warnings.push(`Sheets not imported: ${ignored.map(({ sheet }) => sheet).join(", ")}. Only the six supported inventory sheets are imported; summary/configuration and differently formatted sheets are left untouched.`);
  if (!entries.length) throw new Error("No supported collection rows were found in this workbook.");
  return { entries, summary: { imported: entries.length, skipped, bySheet, warnings } };
}

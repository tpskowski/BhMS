export const entryCategories = [
  "miniature",
  "terrain",
  "accessory",
  "board-game",
  "supply",
  "collectible",
] as const;

export type EntryCategory = (typeof entryCategories)[number];

export const ownershipStates = ["owned", "wishlist", "preordered", "sold"] as const;
export type OwnershipState = (typeof ownershipStates)[number];

export const hobbyStatuses = [
  "unknown",
  "unassembled",
  "assembled",
  "primed",
  "wip",
  "painted",
  "prepainted",
  "to-strip",
  "commissioned",
] as const;

export type HobbyStatus = (typeof hobbyStatuses)[number];

export type CollectionQuantity = number | "?";

export interface CollectionEntry {
  id: string;
  name: string;
  category: EntryCategory;
  ownership: OwnershipState;
  quantity: CollectionQuantity;
  unitScore?: number;
  manufacturer?: string;
  gameSystem?: string;
  faction?: string;
  material?: string;
  itemType?: string;
  loadout?: string;
  /** Name of the boxed set this record's miniatures came from. */
  boxedSet?: string;
  manufacturerId?: string;
  gameSystemId?: string;
  factionId?: string;
  materialId?: string;
  hobbyStatus: HobbyStatus;
  acquiredAt?: string;
  paintedAt?: string;
  msrp?: number;
  paid?: number;
  notes?: string;
  storage?: string;
  seller?: string;
  legacy?: {
    workbook?: string;
    sheet: string;
    row: number;
    status?: string;
  };
  createdAt: string;
  updatedAt: string;
}

export type CatalogItemType = "manufacturer" | "gameSystem" | "faction" | "material";

export interface CatalogItem {
  id: string;
  type: CatalogItemType;
  value: string;
  parentId?: string;
  source: "builtin" | "user";
  createdAt: string;
  updatedAt: string;
}

export type PaintStockState = "owned" | "wanted" | "reference";

export interface PaintCompany {
  id: string;
  name: string;
  source: "builtin" | "user";
  createdAt: string;
  updatedAt: string;
}

export interface Paint {
  id: string;
  companyId: string;
  name: string;
  productCode?: string;
  colorHex?: string;
  paintType?: string;
  stock: PaintStockState;
  quantity: number;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface PaintRecipeStep {
  id: string;
  section?: string;
  area: string;
  technique: string;
  paintId?: string;
  mix?: string;
  notes?: string;
}

export interface PaintRecipe {
  id: string;
  name: string;
  description?: string;
  image?: { dataUrl: string; alt: string };
  steps: PaintRecipeStep[];
  modelIds: string[];
  factions: string[];
  /** Stable links; factions holds only unresolved legacy labels after migration. */
  factionIds?: string[];
  createdAt: string;
  updatedAt: string;
}

export interface PaintingSession {
  id: string;
  title: string;
  date: string;
  durationMinutes?: number;
  notes?: string;
  modelIds: string[];
  recipeSnapshot?: {
    recipeId: string;
    name: string;
    description?: string;
    capturedAt: string;
    steps: (Omit<PaintRecipeStep, "paintId"> & {
      paint?: { id: string; name: string; companyName: string; productCode?: string; colorHex?: string };
    })[];
  };
  statusApplied?: HobbyStatus;
  createdAt: string;
  updatedAt: string;
}

export interface LogPaintingSessionInput {
  id: string;
  title: string;
  date: string;
  durationMinutes?: number;
  notes?: string;
  modelIds: string[];
  recipeId?: string;
  hobbyStatus?: HobbyStatus;
}

export interface BackupPayload {
  format: "quartermaster-backup";
  version: 1 | 2 | 3;
  exportedAt: string;
  entries: CollectionEntry[];
  customCatalog: CatalogItem[];
  paintCompanies?: PaintCompany[];
  paints?: Paint[];
  paintRecipes?: PaintRecipe[];
  paintingSessions?: PaintingSession[];
}

export interface ImportSummary {
  imported: number;
  skipped: number;
  bySheet: Record<string, number>;
  warnings: string[];
}

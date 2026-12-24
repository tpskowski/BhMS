import type { BackupPayload, CollectionEntry, CatalogItem, PaintCompany, Paint, PaintRecipe, PaintingSession, LogPaintingSessionInput } from "../src/types";
export interface DataRecords {
  entries: CollectionEntry[];
  customCatalog: CatalogItem[];
  paintCompanies: PaintCompany[];
  paints: Paint[];
  paintRecipes: PaintRecipe[];
  paintingSessions: PaintingSession[];
}
export type DataKind = keyof DataRecords;
export type Changes = { upsert?: Partial<DataRecords>; delete?: Partial<Record<DataKind, string[]>> };
export const dataKinds: DataKind[];
export const recipeImageMaxBytes: number;
export function parseRecord<K extends DataKind>(kind: K, value: unknown): DataRecords[K][number];
export function parseData(value: unknown): DataRecords;
export function emptyData(): DataRecords;
export function migrateCatalogData(value: unknown): DataRecords;
export function parseChanges(value: unknown): Changes;
export function applyChanges(data: DataRecords, changes: Changes): DataRecords;
export function logPaintingSession(data: DataRecords, input: LogPaintingSessionInput, now?: string): DataRecords;
export function parseBackup(value: unknown): BackupPayload & DataRecords;
export function validationMessage(error: unknown): string;

import type { DataRecords } from "./data-schema.mjs";
import type { CatalogItem, CatalogItemType } from "../src/types";
export const catalogFields: CatalogItemType[];
export function catalogKey(item: Pick<CatalogItem, "type" | "value" | "parentId">): string;
export function linkCatalogRecords(data: DataRecords, entryIds?: Set<string>, recipeIds?: Set<string>): DataRecords;
export function refreshCatalogLabels(data: DataRecords): DataRecords;

import type { CollectionQuantity } from "./types";

/** Unknown is retained in records; only statistical calculations treat it as zero. */
export function quantityForStats(quantity: CollectionQuantity): number {
  return quantity === "?" ? 0 : quantity;
}

export function formatQuantity(quantity: CollectionQuantity): string {
  return quantity === "?" ? "?" : new Intl.NumberFormat("en-US").format(quantity);
}

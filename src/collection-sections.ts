import type { CollectionEntry, EntryCategory } from "./types";

// Legacy books and accessories share a category. Keep unclassified records
// visible so an absent or unfamiliar item type cannot hide a book.
const accessoryTypes = new Set([
  "accessory", "accessories", "battlemap", "battle map", "cards", "card", "dice",
  "game mat", "gaming mat", "mat", "tokens", "token", "starter", "starter set",
  "expansion", "ruler", "rulers", "template", "templates", "decals",
]);

export function isAccessoryEntry(entry: CollectionEntry): boolean {
  return entry.category === "accessory" && accessoryTypes.has(entry.itemType?.trim().toLowerCase() ?? "");
}

export type CollectionSection = "miniatures" | "books" | "supplies";

export const collectionSections: Record<CollectionSection, {
  title: string;
  description: string;
  categories: EntryCategory[];
  defaultCategory: EntryCategory;
}> = {
  miniatures: { title: "Miniatures", description: "Miniatures, terrain and collectibles.", categories: ["miniature", "terrain", "collectible"], defaultCategory: "miniature" },
  books: { title: "Books", description: "Books, gaming accessories and board games.", categories: ["accessory", "board-game"], defaultCategory: "accessory" },
  supplies: { title: "Supplies", description: "Tools, basing materials and other hobby supplies.", categories: ["supply"], defaultCategory: "supply" },
};

export function isPaintingModel(entry: CollectionEntry) {
  return collectionSections.miniatures.categories.includes(entry.category)
    && (entry.ownership === "owned" || entry.ownership === "preordered");
}

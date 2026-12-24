import type { CatalogItem, CatalogItemType, EntryCategory, HobbyStatus, OwnershipState, PaintRecipe } from "./types";

export const catalogVersion = "2026.09";

export const manufacturers = [
  "AK Interactive",
  "AMG",
  "Archon Studio",
  "Arena Rex",
  "Army Painter",
  "Art of War",
  "Battlefront",
  "Catalyst",
  "CMON",
  "Corvus Belli",
  "Firelock Games",
  "Forge World",
  "Freecompany",
  "Galeforce 9",
  "Games Workshop",
  "Gamer's Grass",
  "GTC",
  "Highland Miniatures",
  "Kingdom Death",
  "Mantic",
  "Metal King",
  "Modiphius",
  "Monster Fight Club",
  "Osprey Games",
  "Para Bellum",
  "Printable Scenery",
  "Pro Acryl",
  "Red Grass",
  "TTCombat",
  "Vallejo",
  "Warcradle",
  "Wargames Atlantic",
  "Warlord Games",
] as const;

export const gameSystems = [
  "30k",
  "40k",
  "Adeptus Titanicus",
  "Aeronautica Imperialis",
  "Age of Sigmar",
  "Arena Rex",
  "Armoured Clash",
  "A Song of Ice and Fire",
  "Battletech",
  "Blood & Plunder",
  "Blood Bowl",
  "Bushido",
  "Conquest",
  "Crisis Protocol",
  "Cyberpunk: Combat Zone",
  "Dropfleet Commander",
  "Dystopian Wars",
  "Fallout: Wasteland Warfare",
  "Flames of War",
  "Frostgrave",
  "Hail Caesar Epic",
  "Halo Flashpoint",
  "Imperialis",
  "Infinity",
  "Kingdom Death",
  "Legion",
  "Moonstone",
  "Necromunda",
  "Old World",
  "Relicblade",
  "Rumbleslam",
  "Shatterpoint",
  "Stargrave",
  "Trench Crusade",
  "Underworlds",
  "Warcry",
] as const;

const companySystems: Record<string, readonly string[]> = {
  AMG: ["Crisis Protocol", "Legion", "Shatterpoint"],
  "Arena Rex": ["Arena Rex"],
  Battlefront: ["Flames of War"],
  Catalyst: ["Battletech"],
  CMON: ["A Song of Ice and Fire"],
  "Corvus Belli": ["Infinity"],
  "Firelock Games": ["Blood & Plunder"],
  "Games Workshop": ["30k", "40k", "Adeptus Titanicus", "Aeronautica Imperialis", "Age of Sigmar", "Blood Bowl", "Imperialis", "Necromunda", "Old World", "Underworlds", "Warcry"],
  GTC: ["Bushido"],
  "Kingdom Death": ["Kingdom Death"],
  Mantic: ["Halo Flashpoint"],
  Modiphius: ["Fallout: Wasteland Warfare"],
  "Monster Fight Club": ["Cyberpunk: Combat Zone"],
  "Osprey Games": ["Frostgrave"],
  "Para Bellum": ["Conquest"],
  TTCombat: ["Dropfleet Commander", "Rumbleslam"],
  Warcradle: ["Armoured Clash", "Dystopian Wars"],
  "Warlord Games": ["Hail Caesar Epic"],
};

export const materials = [
  "Finecast",
  "HIPS",
  "Metal",
  "Mixed",
  "Printed",
  "Resin",
  "Soft Plastic",
  "Thermoplastic",
] as const;

export function catalogSlug(value: string) {
  return value.toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

export function catalogItemId(type: CatalogItemType, value: string) {
  return `catalog:${type}:${catalogSlug(value)}`;
}

export function createDefaultCatalog(timestamp = new Date().toISOString()): CatalogItem[] {
  const companyItems = manufacturers.map((value) => ({
    id: catalogItemId("manufacturer", value),
    type: "manufacturer" as const,
    value,
    source: "builtin" as const,
    createdAt: timestamp,
    updatedAt: timestamp,
  }));
  const companyBySystem = new Map<string, string>();
  Object.entries(companySystems).forEach(([company, systems]) => {
    systems.forEach((system) => companyBySystem.set(system, catalogItemId("manufacturer", company)));
  });
  const systemItems = gameSystems.map((value) => ({
    id: catalogItemId("gameSystem", value),
    type: "gameSystem" as const,
    value,
    parentId: companyBySystem.get(value),
    source: "builtin" as const,
    createdAt: timestamp,
    updatedAt: timestamp,
  }));
  const materialItems = materials.map((value) => ({
    id: catalogItemId("material", value),
    type: "material" as const,
    value,
    source: "builtin" as const,
    createdAt: timestamp,
    updatedAt: timestamp,
  }));
  return [...companyItems, ...systemItems, ...materialItems];
}

export function catalogOptionsForParent(items: CatalogItem[], type: CatalogItemType, parentId?: string) {
  return items
    .filter((item) => item.type === type && (!parentId || !item.parentId || item.parentId === parentId))
    .sort((left, right) => left.value.localeCompare(right.value));
}

export function factionLabel(item: CatalogItem, catalog: CatalogItem[]) {
  const system = catalog.find((candidate) => candidate.id === item.parentId);
  return `${item.value} · ${system?.value ?? "Unassigned"}`;
}

export function recipeFactionLabels(recipe: PaintRecipe, catalog: CatalogItem[]) {
  const byId = new Map(catalog.map((item) => [item.id, item]));
  return [...(recipe.factionIds ?? []).map((id) => {
    const item = byId.get(id);
    return item ? factionLabel(item, catalog) : "Missing faction";
  }), ...recipe.factions.map((value) => `${value} (unlinked)` )];
}

export const categoryLabels: Record<EntryCategory, string> = {
  miniature: "Miniatures",
  terrain: "Terrain",
  accessory: "Accessories & books",
  "board-game": "Board games",
  supply: "Supplies",
  collectible: "Collectibles",
};

export const hobbyStatusLabels: Record<HobbyStatus, string> = {
  unknown: "Unknown",
  unassembled: "Unassembled",
  assembled: "Assembled",
  primed: "Primed",
  wip: "In progress",
  painted: "Painted",
  prepainted: "Prepainted",
  "to-strip": "To strip",
  commissioned: "Commissioned",
};

export const ownershipLabels: Record<OwnershipState, string> = {
  owned: "Owned",
  wishlist: "Wishlist",
  preordered: "Preordered",
  sold: "Sold",
};

export const statusOrder: HobbyStatus[] = [
  "unknown",
  "unassembled",
  "assembled",
  "primed",
  "wip",
  "painted",
  "prepainted",
  "to-strip",
  "commissioned",
];

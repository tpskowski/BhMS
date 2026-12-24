// Labels remain readable in exports; IDs are the source of relationship identity.
export const catalogFields = ["manufacturer", "gameSystem", "faction", "material"];
export const catalogKey = (item) => JSON.stringify([item.type, item.type === "faction" ? item.parentId ?? "" : "", item.value.trim().toLowerCase()]);

export function linkCatalogRecords(data, entryIds, recipeIds) {
  const catalog = [...data.customCatalog];
  const byKey = new Map();
  const addIndex = (item) => { const key = catalogKey(item); byKey.set(key, [...(byKey.get(key) ?? []), item]); };
  catalog.forEach(addIndex);
  function resolve(type, value, parentId, now) {
    if (!value?.trim()) return undefined;
    const candidates = byKey.get(catalogKey({ type, value, parentId })) ?? [];
    if (candidates.length) return candidates.length === 1 ? candidates[0].id : undefined;
    const item = { id: crypto.randomUUID(), type, value: value.trim(), ...(parentId ? { parentId } : {}), source: "user", createdAt: now, updatedAt: now };
    catalog.push(item); addIndex(item);
    return item.id;
  }
  const entries = data.entries.map((entry) => {
    if (entryIds && !entryIds.has(entry.id)) return entry;
    const next = { ...entry };
    for (const field of catalogFields) {
      if (next[`${field}Id`]) continue; // Never guess a replacement for an explicit ID.
      if (field === "faction" && next.gameSystem && !next.gameSystemId) continue;
      const linkedId = resolve(field, next[field], field === "faction" ? next.gameSystemId : undefined, next.updatedAt);
      if (linkedId) next[`${field}Id`] = linkedId;
    }
    return next;
  });
  const paintRecipes = data.paintRecipes.map((recipe) => {
    if ((recipeIds && !recipeIds.has(recipe.id)) || recipe.factionIds !== undefined) return recipe;
    const factionIds = [], unresolved = [];
    for (const value of recipe.factions) {
      const candidates = catalog.filter((item) => item.type === "faction" && item.value.trim().toLowerCase() === value.trim().toLowerCase());
      if (candidates.length > 1) { unresolved.push(value); continue; }
      const linkedId = candidates[0]?.id ?? resolve("faction", value, undefined, recipe.updatedAt);
      if (linkedId) factionIds.push(linkedId); else unresolved.push(value);
    }
    return { ...recipe, factionIds: [...new Set(factionIds)], factions: unresolved };
  });
  return refreshCatalogLabels({ ...data, customCatalog: catalog, entries, paintRecipes });
}

export function refreshCatalogLabels(data) {
  const catalog = new Map(data.customCatalog.map((item) => [item.id, item]));
  return { ...data, entries: data.entries.map((entry) => {
    const next = { ...entry };
    for (const field of catalogFields) {
      const item = catalog.get(entry[`${field}Id`]);
      if (item?.type === field) next[field] = item.value;
    }
    return next;
  }) };
}

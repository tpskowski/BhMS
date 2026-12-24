import { useLiveQuery } from "dexie-react-hooks";
import { db } from "./db";

// Keep the empty state and session actions hidden until the related records have loaded.
export function usePaintingData() {
  const entries = useLiveQuery(() => db.entries.toArray(), []);
  const recipes = useLiveQuery(() => db.paintRecipes.toArray(), []);
  const paints = useLiveQuery(() => db.paints.toArray(), []);
  const companies = useLiveQuery(() => db.paintCompanies.toArray(), []);
  return {
    loading: !entries || !recipes || !paints || !companies,
    entries: entries ?? [], recipes: recipes ?? [], paints: paints ?? [], companies: companies ?? [],
  };
}

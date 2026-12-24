import { useLiveQuery } from "dexie-react-hooks";
import { Plus, Search, X } from "lucide-react";
import { useState } from "react";
import { SessionDrawer, SessionLedger } from "../components/PaintingSessions";
import { db, deleteRecords } from "../db";
import { validationMessage } from "../../shared/data-schema.mjs";
import type { PaintingSession } from "../types";

export function SessionsPage() {
  const sessions = useLiveQuery(() => db.paintingSessions.toArray(), []);
  const recipes = useLiveQuery(() => db.paintRecipes.toArray(), []);
  const entries = useLiveQuery(() => db.entries.toArray(), []);
  const [query, setQuery] = useState("");
  const [editor, setEditor] = useState<PaintingSession | "new">();
  const [error, setError] = useState<string>();
  const open = () => setEditor("new");

  async function remove(session: PaintingSession) {
    if (!window.confirm(`Delete “${session.title}”? Model statuses and painted dates will stay as they are.`)) return;
    try {
      setError(undefined);
      await deleteRecords("paintingSessions", [session.id]);
    } catch (err) { setError(validationMessage(err)); }
  }

  if (!sessions || !entries || !recipes) return <p className="page muted" role="status">Loading sessions…</p>;
  return <section className="page sessions-page">
    <header className="workspace-heading">
      <h1>Sessions</h1>
      <button className="button-primary" type="button" onClick={open}><Plus size={17} />Log session</button>
    </header>
    <label className="search-field">
      <Search size={18} />
      <input aria-label="Search sessions" value={query} onChange={e => setQuery(e.target.value)} placeholder="Search sessions, models or recipes…" />
      {query && <button type="button" aria-label="Clear search" onClick={() => setQuery("")}><X size={16} /></button>}
    </label>
    {error && <p className="auth-error" role="alert">{error}</p>}
    <SessionLedger sessions={sessions} entries={entries} query={query} onNew={open} onEdit={setEditor} onDelete={remove} />
    {editor && <SessionDrawer session={editor === "new" ? undefined : editor} entries={entries} recipes={recipes}
      onClose={() => setEditor(undefined)} onSaved={() => setQuery("")} />}
  </section>;
}

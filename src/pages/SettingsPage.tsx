import { useLiveQuery } from "dexie-react-hooks";
import { motion } from "framer-motion";
import { AlertTriangle, Check, Download, FileDown, FileSpreadsheet, HardDrive, KeyRound, Server, Upload, UserPlus, Users } from "lucide-react";
import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { authApi, usersApi, type ManagedUser } from "../api";
import { useAuth } from "../auth";
import { catalogVersion } from "../catalog";
import { createBackup, db, resetAccountData, restoreBackup, getDataRevision } from "../db";
import { prepareCollectionFile, commitCollectionImport, type PreparedImport } from "../importer";
import { parseBackup, validationMessage } from "../../shared/data-schema.mjs";
import type { ImportSummary } from "../types";
import { importTemplate } from "../importTemplate";
import { ThemeControl } from "../components/ThemeControl";

const browserRestoreLimit = 25 * 1024 * 1024;
const largeBackupNotice = "This backup exceeds 25 MiB. It requires the server operator to restore it with bhms restore-json. Verify recovery before clearing or replacing your data.";
const recoveryReminder = "Keep a verified backup of your current account first. Backups over 25 MiB require the server operator to restore.";

function downloadFile(file: Blob, filename: string) {
  const url = URL.createObjectURL(file);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export function SettingsPage() {
  const { user, logout } = useAuth();
  const stats = useLiveQuery(async () => ({
    entries: await db.entries.count(),
    custom: await db.customCatalog.count(),
    paints: await db.paints.count(),
    recipes: await db.paintRecipes.count(),
    sessions: await db.paintingSessions.count(),
  }), [], { entries: 0, custom: 0, paints: 0, recipes: 0, sessions: 0 });
  const workbookRef = useRef<HTMLInputElement>(null);
  const parsing = useRef<AbortController | null>(null);
  useEffect(() => () => parsing.current?.abort(), []);
  const restoreRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<"parsing" | "import" | "restore" | "backup" | "clear">();
  const [preview, setPreview] = useState<PreparedImport>();
  const [includeDuplicates, setIncludeDuplicates] = useState(false);
  const [importResult, setImportResult] = useState<ImportSummary>();
  const [message, setMessage] = useState<string>();
  const [users, setUsers] = useState<ManagedUser[]>([]);
  const [newUsername, setNewUsername] = useState("");
  const [newPassword, setNewPassword] = useState("");

  useEffect(() => {
    if (user.role !== "admin") return;
    void usersApi.list().then((result) => setUsers(result.users)).catch(() => setMessage("Account list could not be loaded."));
  }, [user.role]);

  async function handleWorkbook(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || busy) return;
    const controller = new AbortController();
    parsing.current = controller;
    setBusy("parsing");
    setMessage(undefined);
    setPreview(undefined);
    setImportResult(undefined);
    setIncludeDuplicates(false);
    try {
      const next = await prepareCollectionFile(file, controller.signal);
      if (!controller.signal.aborted) setPreview(next);
    } catch (error) {
      if (!controller.signal.aborted) setMessage(error instanceof Error ? error.message : "The workbook could not be imported.");
    } finally {
      parsing.current = null;
      setBusy(undefined);
    }
  }

  async function confirmImport() {
    if (!preview || busy) return;
    setBusy("import");
    try {
      setImportResult(await commitCollectionImport(preview, includeDuplicates));
      setPreview(undefined);
      setMessage("Import saved to your account.");
    } catch (error) { setMessage(validationMessage(error)); }
    finally { setBusy(undefined); }
  }

  async function handleBackup() {
    setBusy("backup");
    setMessage(undefined);
    try {
      const file = await createBackup();
      const large = file.size > browserRestoreLimit;
      if (large && !window.confirm(`${largeBackupNotice}\n\nDownload the file anyway?`)) {
        setMessage(largeBackupNotice);
        return;
      }
      downloadFile(file, `bhms-backup-${new Date().toISOString().slice(0, 10)}.json`);
      setMessage(large ? largeBackupNotice : "Backup download started. Verify the file and keep a copy outside this server.");
    } catch (error) { setMessage(validationMessage(error)); }
    finally { setBusy(undefined); }
  }

  async function handleRestore(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setBusy("restore");
    setMessage(undefined);
    const revision = getDataRevision();
    try {
      if (file.size > browserRestoreLimit) throw new Error(largeBackupNotice);
      const payload = parseBackup(JSON.parse(await file.text()));
      if (new Blob([JSON.stringify(payload)]).size > browserRestoreLimit) throw new Error("The upgraded backup exceeds 25 MiB. Ask the server operator for help before replacing your data.");
      if (!window.confirm(`${recoveryReminder}\n\nReplace ALL account data, including ${stats.entries.toLocaleString()} collection records, paints, recipes, painting sessions, and catalog settings, with this backup?`)) return;
      await restoreBackup(payload, revision);
      setPreview(undefined);
      setMessage(`Restored ${payload.entries.length.toLocaleString()} records.`);
    } catch (error) {
      setMessage(validationMessage(error));
    } finally {
      setBusy(undefined);
    }
  }

  async function clearLocalData() {
    if (!window.confirm(`${recoveryReminder}\n\nPermanently remove this account's models, paints, recipes, painting sessions, and custom catalog settings?`)) return;
    setBusy("clear");
    try {
      await resetAccountData();
      setImportResult(undefined);
      setPreview(undefined);
      setMessage("Account data removed and the catalog reset to its defaults.");
    } catch (error) { setMessage(validationMessage(error)); }
    finally { setBusy(undefined); }
  }

  async function createUser(event: FormEvent) {
    event.preventDefault();
    try {
      const result = await usersApi.create(newUsername.trim(), newPassword);
      setUsers((current) => [...current, result.user].sort((left, right) => left.username.localeCompare(right.username)));
      setNewUsername("");
      setNewPassword("");
      setMessage(`${result.user.username} can now sign in.`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "The account could not be created.");
    }
  }

  async function toggleUser(account: ManagedUser) {
    try {
      const result = await usersApi.update(account.id, { disabled: !account.disabled });
      setUsers((current) => current.map((candidate) => candidate.id === account.id ? result.user : candidate));
      setMessage(`${account.username} ${result.user.disabled ? "disabled" : "enabled"}.`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "The account could not be updated.");
    }
  }

  async function changePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const password = String(form.get("newPassword") ?? "");
    if (password !== String(form.get("confirmPassword") ?? "")) {
      setMessage("The new passwords do not match.");
      return;
    }
    try {
      await authApi.changePassword(String(form.get("currentPassword") ?? ""), password);
      formElement.reset();
      setMessage("Password updated. Other signed-in devices were logged out.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "The password could not be updated.");
    }
  }

  return (
    <motion.section className="page settings-page" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}>
      <header className="page-heading compact-page-heading">
        <span className="eyebrow">Account data</span>
        <h1>Data & backup</h1>
        <p>Import the workbook, create a portable backup, restore your server account, or manage access.</p>
        <ThemeControl />
      </header>

      {message && <div className="message-strip" role="status">{message}</div>}

      <div className="settings-layout">
        <section className="settings-primary">
          <div className="settings-section-heading">
            <div><span className="section-number">01</span><h2>Bring in the workbook</h2></div>
            <FileSpreadsheet size={24} aria-hidden="true" />
          </div>
          <p>The workbook is parsed in your browser, then the resulting collection records are saved to your account.</p>
          <div className="action-line">
            <div><strong>XLSX or CSV</strong><span>Use the BhMS format, or import the existing multi-sheet workbook</span></div>
            <button className="button-primary" onClick={() => workbookRef.current?.click()} disabled={!!busy}><Upload size={17} /> {busy === "parsing" ? "Reading…" : busy === "import" ? "Importing…" : "Choose file"}</button>
            {busy === "parsing" && <button className="button-secondary" onClick={() => parsing.current?.abort()}>Cancel import</button>}
            <input ref={workbookRef} type="file" accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv" hidden onChange={handleWorkbook} />
          </div>

          <div className="sample-downloads">
            <div><strong>Start with a blank template</strong><span>Keep the headers unchanged and add one record per row.</span></div>
            {(["xlsx", "csv"] as const).map((format) =>
              <button key={format} className="button-secondary" onClick={() => downloadFile(importTemplate(format), `bhms-import.${format}`)}>
                <FileDown size={16} /> {format.toUpperCase()} template
              </button>)}
          </div>

          {preview && <section className="import-result" aria-label="Import preview">
            <strong>Review before importing</strong>
            <p>{preview.entries.length} valid rows · {preview.errors.length} invalid rows · {preview.sourceDuplicateIds.length} repeated rows within this file (preserved) · {preview.duplicateIds.length} rows already represented in your account</p>
            <p>Invalid rows will be skipped. No account data has been changed yet.</p>
            <label><input type="checkbox" checked={includeDuplicates} onChange={(event) => setIncludeDuplicates(event.target.checked)} /> Also import rows already represented in my account</label>
            <p>Repeated rows in this file remain separate records, including identical dates. Matching existing account records is one-for-one, ignoring source filenames and record metadata. Re-importing with the option above adds extra records; it does not update existing ones.</p>
            <p>Collection and wishlist views stack records only when all non-date fields match. Dates stay on each original record; differing dates display as “Various”.</p>
            {preview.summary.warnings.map((warning, index) => <p key={index}>{warning}</p>)}
            {preview.errors.length > 0 && <details><summary>Row errors ({preview.errors.length})</summary>{preview.errors.map((error, index) => <p key={index}>{error}</p>)}</details>}
            <button className="button-primary" type="button" disabled={!!busy || preview.entries.length - (includeDuplicates ? 0 : preview.duplicateIds.length) === 0} onClick={() => void confirmImport()}>Import {preview.entries.length - (includeDuplicates ? 0 : preview.duplicateIds.length)} row{preview.entries.length - (includeDuplicates ? 0 : preview.duplicateIds.length) === 1 ? "" : "s"}</button>
            <button className="button-secondary" type="button" disabled={!!busy} onClick={() => setPreview(undefined)}>Cancel</button>
          </section>}

          {importResult && (
            <motion.div className="import-result" initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }}>
              <div><Check size={18} /><strong>{importResult.imported.toLocaleString()} records imported</strong></div>
              <dl>{Object.entries(importResult.bySheet).map(([sheet, count]) => <div key={sheet}><dt>{sheet}</dt><dd>{count.toLocaleString()}</dd></div>)}</dl>
              {importResult.warnings.map((warning) => <p key={warning}><AlertTriangle size={15} /> {warning}</p>)}
            </motion.div>
          )}

          <div className="settings-section-heading spaced">
            <div><span className="section-number">02</span><h2>Keep a portable copy</h2></div>
            <HardDrive size={24} aria-hidden="true" />
          </div>
          <p>A JSON backup includes your collection, catalog, paints, recipes and painting history. Restore files up to 25 MiB here. Larger version 3 files require the server operator.</p>
          <div className="action-line">
            <div><strong>BhMS backup</strong><span>{stats.entries.toLocaleString()} records · includes custom catalog additions</span></div>
            <button className="button-secondary" onClick={handleBackup} disabled={!!busy}><Download size={17} /> {busy === "backup" ? "Preparing…" : "Download backup"}</button>
          </div>
          <div className="action-line">
            <div><strong>Restore a backup</strong><span>Replaces the collection stored in your account</span></div>
            <button className="button-secondary" onClick={() => restoreRef.current?.click()} disabled={!!busy}><Upload size={17} /> {busy === "restore" ? "Restoring…" : "Choose backup"}</button>
            <input ref={restoreRef} type="file" accept="application/json,.json" hidden onChange={handleRestore} />
          </div>

          <div className="settings-section-heading spaced">
            <div><span className="section-number">03</span><h2>Account access</h2></div>
            <Users size={24} aria-hidden="true" />
          </div>
          <p>Each account has a separate collection. Only administrators can create or disable accounts.</p>
          <button className="button-secondary" type="button" onClick={() => void logout()}>Sign out</button>
          {user.role === "admin" && <>
            <form className="account-create" onSubmit={createUser}>
              <label className="field"><span>Username</span><input value={newUsername} onChange={(event) => setNewUsername(event.target.value)} minLength={3} maxLength={40} required autoComplete="off" /></label>
              <label className="field"><span>Temporary password</span><input value={newPassword} onChange={(event) => setNewPassword(event.target.value)} type="password" minLength={12} maxLength={200} required autoComplete="new-password" /></label>
              <button className="button-primary" type="submit"><UserPlus size={16} /> Add account</button>
            </form>
            <div className="account-list">
              {users.map((account) => <div key={account.id}><span><strong>{account.username}</strong><small>{account.role}{account.id === user.id ? " · you" : ""}</small></span><button className="button-secondary" type="button" disabled={account.id === user.id} onClick={() => void toggleUser(account)}>{account.disabled ? "Enable" : "Disable"}</button></div>)}
            </div>
          </>}
          <form className="password-form" onSubmit={changePassword}>
            <div><KeyRound size={18} /><strong>Change your password</strong></div>
            <label className="field"><span>Current password</span><input name="currentPassword" type="password" required autoComplete="current-password" /></label>
            <label className="field"><span>New password</span><input name="newPassword" type="password" minLength={12} maxLength={200} required autoComplete="new-password" /></label>
            <label className="field"><span>Confirm password</span><input name="confirmPassword" type="password" minLength={12} maxLength={200} required autoComplete="new-password" /></label>
            <button className="button-secondary" type="submit">Update password</button>
          </form>
        </section>

        <aside className="data-inspector">
          <span className="eyebrow">Signed-in account</span>
          <strong className="inspector-count">{stats.entries.toLocaleString()}</strong>
          <span>collection records</span>
          <div className="inspector-rule" />
          <dl>
            <div><dt>Server storage</dt><dd>SQLite</dd></div>
            <div><dt>Local cache</dt><dd>IndexedDB</dd></div>
            <div><dt>Catalog</dt><dd>{catalogVersion}</dd></div>
            <div><dt>Catalog values</dt><dd>{stats.custom}</dd></div>
            <div><dt>Paint library</dt><dd>{stats.paints} paints · {stats.recipes} recipes</dd></div>
            <div><dt>Painting history</dt><dd>{stats.sessions} sessions</dd></div>
            <div><dt>Account</dt><dd>{user.username}</dd></div>
          </dl>
          <div className="privacy-seal"><Server size={22} /><span><strong>Server-backed</strong>Your collection is isolated to this account.</span></div>
        </aside>
      </div>

      <section className="danger-zone">
        <div><span className="eyebrow">Destructive action</span><h2>Clear account data</h2><p>This removes the server copy. Verify that you can restore a backup first.</p></div>
        <button className="button-danger" onClick={clearLocalData} disabled={!!busy}>Remove all records</button>
      </section>
    </motion.section>
  );
}

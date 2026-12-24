# BhMS — Behold My Stuff

BhMS tracks a private miniature collection, paint inventory, recipes and dated painting sessions. One Rust executable serves the React/Vite PWA and its API. Each account owns its records in one SQLite database. Sign-in and saving require connectivity.

**Version 1.0 release candidate**

Use an empty database for a first installation. Version 1.0 establishes the Rust schema and uses Argon2id for all accounts. Portable JSON backups v1–3, XLSX and CSV imports are supported. See [release checks](PLAN.md), [measured performance](BENCHMARKS.md) and [the Oracle VPS runbook](deploy/ORACLE_VPS.md) before deployment.

## Appearance

Dice & Paint light and dark themes share semantic tokens in `src/theme.css`. Headings use self-hosted Noto Serif Display Black (900); the interface uses self-hosted variable Noto Sans (100–900). Font sources and SIL Open Font Licenses are documented in [`public/fonts/README.md`](public/fonts/README.md).

The **Theme** selector is available in the desktop sidebar, **Data & backup**, and the sign-in screen. **Use device setting** follows the operating system; explicit Light/Dark choices persist in this browser, not in the account database. A blocking same-origin bootstrap applies the preference before page styles render and synchronizes changes between tabs. If browser storage is blocked, an explicit choice lasts only for the current document.

See [theme verification and limitations](THEME_VERIFICATION.md) for test coverage and browser checks.

## Architecture

**Cost Tracking** in the left navigation contains paid/MSRP summaries and spending charts by date, category, manufacturer, system and faction. Filter by acquisition year, category, or include sold purchases. Amounts are record-level allocations and are never multiplied by quantity; missing costs and dates are called out. Wishlist records are excluded. Overview and collection tables omit costs; the record editor and expanded stack details retain them.

Paint charts are available from **Recipe book → Paint charts** and **Supplies → Paint charts**. Nine reference PDFs have HTML charts with 1,367 searchable swatches (including Speedpaint Medium), range/type filters, name/code sorting, source-page links and coverage notes. Speedpaint 2.0 uses official cube names, searchable secondary descriptions and three-part dots sampled from the cube faces. These are reference charts; browsing does not add paints to your inventory. PDF colours are approximate. See [PDF coverage](PAINT_PDF_COVERAGE.md) for the source inventory and omissions.

The backend uses Axum, Tokio, SQLx, Serde, Tower and structured tracing. WAL readers share a four-connection pool. Normal writes validate submitted records and their affected links, then commit a revision and return just the changes. The browser applies them in one IndexedDB transaction. Passwords use Argon2id.

See [architecture, data model and API](ARCHITECTURE.md) and [release checklist](PLAN.md).

## Local development

Install current stable Rust with rustfmt and Clippy, a C toolchain for bundled SQLite, and current Node 22 LTS or Node 24 with npm for the frontend. Use the repository root as the working directory.

```sh
npm ci
npm run build
QM_ENV=development cargo run --locked
```

In PowerShell set `$env:QM_ENV="development"` in that terminal before `cargo run --locked`. Open http://127.0.0.1:3003/ or start `npm run dev -- --host 127.0.0.1` in a second terminal for Vite. Development binds to loopback, uses `dev-data/quartermaster.sqlite` and allows HTTP. Use a disposable installation. A configured setup token is required even in development if supplied.

Without `QM_ENV=development`, production checks apply. See [deployment](deploy/ORACLE_VPS.md) for the exact origin, proxy, first-run token, volume layout, timer and TLS settings. Use one application process per database.

```sh
cargo fmt --check
cargo clippy --all-targets -- -D warnings
cargo test
cargo build --release --locked
cargo audit --deny warnings
npm test
npm run test:api
npm run build
npm audit
python3 scripts/smoke.py target/release/bhms
```

Install cargo-audit with `cargo install cargo-audit --locked` if needed. Build the release binary before running the HTTP contract tests with `npm run test:api`. They launch temporary local servers and use disposable data. The smoke test uses Python's standard library, temporary databases and loopback. Use the .exe suffix on Windows. The frontend uses a scoped Workbox glob dependency override to avoid advisories in its previous glob/minimatch tree. Check service worker generation on dependency updates.

## Deploying or upgrading

Follow [the deployment and recovery runbook](deploy/ORACLE_VPS.md). The Compose service publishes only on 127.0.0.1:3003. Caddy handles HTTPS. The runtime has no Node dependency. Test a full backup and restore on an isolated volume before relying on a new installation.

## Accounts

On phones, the bottom bar opens Overview, Minis, Recipes and Sessions. **More** contains the other destinations, theme selector and sign-out control.

**Overview** counts owned and preordered miniatures, terrain and collectibles by quantity. Painted and prepainted models count toward completion. Click a status or system to open Miniatures with the same filters. Overview shows the seven largest systems. **View all systems** opens a searchable list with every system, including Unassigned. **On the bench** shows the three most recently updated records in progress. Each opens its most recently updated linked recipe, or the record editor when no recipe is linked. Recent additions opens individual records by acquisition date.

The collection navigation splits the collection into **Miniatures** (including terrain and collectibles), **Books** (including accessories and board games), and **Supplies**. Supplies includes general inventory and the existing Paint library. Records keep their original categories and data; new records default to the category of the section you opened. Wishlist continues to include every category.

Production refuses to start with an empty account database unless a setup token is configured. Only someone holding that token can create the administrator, and the setup endpoint closes once an account exists. Development may omit the token; keep development servers private. Administrators can create and disable members under **Data & backup → Account access**. Disabling an account revokes its sessions, including after it is enabled again. Password changes invalidate the user's other sessions.

Account changes in another tab hide the old view and require a reload. Requests carry the displayed account ID and the server rejects a mismatched cookie. A network failure during sign-out leaves the view signed in with an error instead of claiming the session was revoked. Browser caches are separated by account, but are not encrypted; use a trusted browser profile on shared computers.

To change your own password, use **Change your password** and enter your current password. This also applies to administrators. If the administrator password is lost, use the operator recovery steps below.

There is no public sign-up, email recovery, or outbound email dependency. An administrator can disable an account and manage access locally.

### Operator-only administrator recovery

```sh
docker compose exec bhms bhms recover --list
docker compose exec bhms bhms recover ADMIN_USERNAME
```

This requires access to the existing server database. Enter the new password twice at the hidden prompt. A successful reset enables that administrator and revokes all their sessions. The alternative `recover ADMIN_USERNAME --password-stdin` accepts a pipe. Keep passwords out of command arguments. For native installations run the same subcommands as the service user with the correct `DATA_DIR`.

## Migrating the browser-only version

IndexedDB is scoped to the old site’s exact origin, so a new Linux hostname cannot read data stored by the previous deployment.

1. Open the old deployment and download a BhMS JSON backup.
2. Deploy the server version and create the first administrator.
3. Open **Data & backup → Restore a backup** and choose that JSON file.

The old unscoped browser database is left untouched and is no longer automatically uploaded to the first administrator. Export from the old app before upgrading even when keeping the same origin, then deliberately restore into the chosen account. Do not clear browser storage until migration has been verified. A direct legacy-cache import screen is not yet implemented.

XLSX and CSV imports are still parsed in the browser. Only the resulting collection records are sent to the BhMS server.

## Saves and imports

Use **Data & backup** to download a blank BhMS import template in XLSX or CSV format. Keep the headers, add your records and review the import before saving.

Every data change includes the version of the account that was loaded. If another tab or device has saved newer data, the change is rejected with a reload message; it is never silently merged. Copy unsaved form text before reloading. This conservative account-wide check can also reject edits to different records; automatic merging is deliberately deferred.

XLSX and CSV files are limited to 25 MiB and 50,000 imported records. Use at most 50,001 rows including the header, 256 columns per sheet, 32,767 characters per cell and 1,500,000 cells overall. XLSX files may contain up to 32 worksheets, 100,000 total rows and 48 MiB of expanded data. Blank gaps in a worksheet count toward the cell limit. If the file is too large or parsing exceeds 30 seconds, split it into smaller files. **Cancel import** stops parsing without changing your account.

Imports first show a preview with valid rows, row errors, repeated source rows and matches already in your account. **Repeated rows inside a file are preserved as separate records with unique IDs**, even when all values match. Existing account matches are consumed one-for-one and skipped by default, so reimporting a file is repeat-safe without collapsing its duplicates. The override adds matching rows again; it never updates or replaces existing records. Matching ignores record/catalog IDs, timestamps, and source filenames, but compares the remaining collection fields exactly, including dates. Invalid rows are skipped. The server resolves incoming text labels and commits accepted rows and new catalog values together. Imported manufacturers do not automatically become game publishers.

Collection and wishlist views group matching records for display. Non-date values must match, including quantity, prices, status, classification, notes, storage and original source status. Expand a stack to see dates, sources and costs and edit individual records. Different dates and mixes of known and missing dates display **Various**. Sorting by quantity uses the displayed model total. Turn off stacking to see every record separately. Totals and backups always use the original records.

Press **/** to search the collection. Use **Filters** for more options or remove individual filter chips. Change a single record's status in its row or open the full editor. The editor places additional fields, including Type and Loadout, under **Model details**, **Dates & purchase** and **Storage & notes**. Unsupported sheets are explicitly listed rather than silently guessed.

Collection quantity accepts a nonnegative whole number or **?** for unknown. Unknown quantities are stored and displayed as ?, contribute zero to model totals, painted-model counts and system rankings, and never stack with a known zero. Their record counts, paid allocations and separately entered Unit Strength are retained. Imports turn ?, - and blank quantity cells into ?; an absent quantity column still means one item per row. Other invalid quantity text fails row validation. Numeric quantities already saved by older imports are not changed automatically. Restart the server and reload clients after updating, before importing or saving unknown quantities.

Keep private workbooks and reports in `private-imports/` or outside the project. Git, Vite development serving and Docker builds exclude that directory. The default import tests use a fictional six-sheet workbook. See [reviewing an import](IMPORT_REVIEW.md) for a read-only audit and the optional `QM_TEST_WORKBOOK` regression test.

Restore validates the entire backup before replacing any records, and restore/reset are single server transactions. The browser cache updates only after server confirmation. An uncertain connection result or cache failure asks you to reload before retrying; check the server's saved data to avoid repeating an operation that may already have succeeded. Referenced paints, companies, and models cannot be deleted until their links are removed or reassigned.

Catalog defaults are seeded once, not reinserted on every login. JSON export reads the current server copy, including intentionally empty catalogs. Backups are validated on restore and old supported backups without painting arrays remain readable. Unknown backup versions and broken references are rejected rather than partly imported.

Writes require the displayed account, schema 3 and the loaded revision. The current client also sends the database generation and opts into incremental responses. On login, the server returns changes since the browser's confirmed revision when that history is available. A new browser, restored database or expired history receives a full snapshot. Export always fetches a complete current snapshot. See [the API contract](ARCHITECTURE.md).

## Catalog links and upgrades

Collection records now carry `manufacturerId`, `gameSystemId`, `factionId`, and `materialId` where a catalog link is known. Their text fields remain human-readable labels, refreshed from the linked IDs during server saves. Recipes use `factionIds`; their `factions` array retains only unresolved legacy labels. Renaming a linked value updates model display labels in the same transaction, and recipe faction labels are resolved from their IDs. Historical painting-session recipe snapshots remain unchanged.

Manufacturers and publishers are independent: changing a miniature's maker does not clear or restrict its game. Choosing a different game clears the editor's faction choice. Faction identity is scoped to its system, so two games can both have a faction named Guard without sharing it. Referenced catalog values cannot be deleted; unlink or reassign child values, models, and recipes first. Moving a faction to another game is rejected if its models would retain a mismatched system. Catalog deletion never cascades through children.

The collection editor offers catalog selections plus **Custom / unlinked text**. New text values are learned on save. Ambiguous legacy names are retained without choosing an arbitrary ID; review them under **Catalog → Review unlinked labels** and resolve them in the record/recipe editor. Recipe faction choices show the system name. **Unassigned systems** and **Unassigned factions** remain accessible for catalog maintenance.

The database schema and portable backup format are versioned separately. For future Rust upgrades, stop the service and run `bhms migrate` with the new binary. The command verifies a recovery backup before applying pending changes. Normal startup checks migration history and refuses pending upgrades. See [restore and rollback](deploy/ORACLE_VPS.md#password-recovery-updates-and-rollback).

## Recipe book

Paint swatches use a bundled lookup of 1,367 approximate PDF-derived swatches when a paint has no custom `colorHex` and its company/code or name matches unambiguously. The paint editor shows the source PDF and lets you keep a custom override or use the PDF colour. Speedpaint 2.0 entries store top/left/right colours and an optional secondary name in the bundled reference catalog. No catalogue paints are automatically added to an account. See [PDF coverage and missing sources](PAINT_PDF_COVERAGE.md).

Use **Recipe book → Recipes → New recipe** to write a reusable paint scheme. The book opens on recipes, not a dated activity log. Select a scheme to read its ordered **Method**, or switch to **Paints** for a deduplicated list grouped by company. Search finds recipe names, descriptions, factions, linked models, paints/codes/companies and step text.

The editor opens on **Steps**: area, technique, an optional linked paint, free-text mix/ratio and multiline instructions. Steps can be reordered or removed. **Details & links** holds the description, factions and models. Recipes need no model, date or duration and never change a model's painting status. Paints can be owned, wanted or reference-only; extra ingredients written in free-text mix notes remain in the method rather than being parsed into the paint list. The separate **Paint library** remains available for inventory management. Staged manufacturer research is not yet a released in-app catalog.

Use **Section tag (optional)** to group consecutive steps under one vertical label beside their numbers. Matching adjacent labels share a group; blank tags leave steps ungrouped. New steps inherit the preceding tag, which can be changed or cleared. Tags are searchable and retained in recipe copies, saves, and backups.

Under **Details & links → Example image**, attach one JPG, PNG or WebP photo (up to 10 MB). The app prepares a JPEG up to 1600 pixels on its longest edge and 512 KB. The recipe browser shows a thumbnail; the page has a compact preview that opens an enlarged view. Add an image description, replace the photo, or remove it before saving. Images remain private to the account and are included in JSON and SQLite backups.

**Make a copy** opens an unsaved draft with new recipe/step IDs and a copy suffix. It retains the method, example image and faction links but clears model links, so adapting a scheme does not reassign existing models. Nothing is written until Save recipe; the source is unchanged. All recipes remain private to the signed-in account; there is no public publishing.

Tap a step number to mark it done or undo it. **Reset steps** clears the current checklist. Checks last while you navigate the app and clear on reload or sign-out. Changing a step clears its checkmark for all models using that recipe. Unchanged steps keep their checkmarks when reordered. Opening a recipe from **On the bench** gives that model a separate checklist. Checking steps leaves recipes, model statuses and session history unchanged.

### Painting sessions

Use **Log session** on Overview, in a recipe or in **Sessions**. Starting from a recipe fills in its title and saves a snapshot of the method and linked paints. Starting from the bench also selects the model you opened. If a bookmarked model has been sold, removed or unlinked, select a model before saving. The picker shows current status and spreadsheet source rows. Search by name, faction, system, status, storage or row number to distinguish similar records. With several linked models and no bench selection, choose the records you worked on. You can also log a session without a recipe.

Status updates are optional. A chosen status applies to the entire quantity of each selected record, and **Painted** sets the painted date to the session date. Search **Sessions** by model, title or recipe to review history. Editing a session keeps the model links and recipe snapshot fixed. Editing or deleting a session leaves existing model statuses and painted dates intact.

New JSON exports use backup version 3 and include all six record arrays and catalog links. Versions 1 and 2 remain readable and migrate legacy labels; version 1 has empty session history, so restoring it replaces any existing history after the normal replacement confirmation. Versions 2 and 3 require every record array. Version 3 recipes require an explicit `factionIds` array, even when empty. IndexedDB upgrades to schema 7 and is refreshed from the migrated server data.

## Backups

Use **Data & backup** for portable per-account JSON. Web restores support versions 1–3 up to 25 MiB per request. For larger v3 exports, follow the [offline account restore procedure](deploy/ORACLE_VPS.md#large-portable-backups). A portable export contains no passwords or account ownership information. Use whole-database backups for disaster recovery.

```sh
docker compose exec -T bhms bhms backup
```

The operator command creates a consistent, checked SQLite snapshot in the backup volume. Enable [scheduled and off-server backups](deploy/ORACLE_VPS.md) separately. Protect all snapshots like the live database.

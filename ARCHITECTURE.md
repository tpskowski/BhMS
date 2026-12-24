# BhMS backend

BhMS (Behold My Stuff) retains the existing quartermaster.sqlite filename, quartermaster-backup envelope, X-Quartermaster-* API headers, session cookie and browser storage keys for compatibility with existing accounts and backups.

## Request lifecycle

The Rust 2024 binary lives under `backend/`. Run it from a directory containing the Vite `dist/` tree. Migrations are embedded in the executable. The browser keeps spreadsheet parsing, chart reference data, preferences, PWA behavior, preview decisions and JSON downloads.

| Module | Responsibility |
| --- | --- |
| main, config | Explicit development opt-in, production checks, CLI dispatch, tracing, TCP listener and signal handling |
| http, throttle, error | Axum router, Tower timeout and limits, proxy and CSRF checks, throttles, static assets and public errors |
| auth, password, users | Session identity and role checks, credentials, hashing and user administration |
| data, domain, validation | Conditional requests, typed record kinds and change sets, field validation, snapshots and deltas |
| catalog, painting | Label learning, scoped identities, rename propagation, historical session snapshots and model changes |
| database, repository | SQLx pooling and migrations, selected reads, prepared batches, links, changes and snapshots |
| backup, portable, recovery | Checked database snapshots, separate-volume restore, retention and local administrator recovery |

Use stable Rust, Cargo.lock and the frontend package lock. SQLite is bundled. The Docker builder uses a native build on the selected CPU. Keep migration files immutable and LF-terminated. The initial schema is `migrations/0001_initial.sql`. For each subsequent change, add a higher-numbered SQLx migration. Cargo watches the directory via `build.rs`. Test fresh creation, successful upgrade, transaction rollback and repeated startup.

Startup initializes an empty database and requires an exact match with the embedded migration history on later runs. An offline `bhms migrate` accepts a known prefix, takes a verified backup if an upgrade is pending, applies the remaining migrations and checks SQLite integrity and foreign keys in a single write transaction. Backup, restore and credential recovery also check history. The [operator runbook](deploy/ORACLE_VPS.md) describes recovery into an empty volume.

## Storage decisions

The dashboard, searches and reports already run on the browser cache. A table per UI type would duplicate its many optional fields, order-sensitive recipe steps, nested images and historical snapshots. The Rust design keeps one checked JSON payload per record and normalizes ownership, live reference edges and synchronization metadata. No SQL concatenation includes user input. IDs are local to an account and kind. The same model ID may exist in two accounts.

| Table | Key and invariants |
| --- | --- |
| users | Stable ID, unique case-insensitive username, Argon2id hash, admin/member role, disabled flag and timestamps |
| sessions | SHA-256 token digest, user FK, creation and absolute expiry in milliseconds, expiry and owner indexes |
| account_data_state | One row per user, initialized flag, monotonically increasing revision, cache generation and earliest available delta |
| records | Strict, without rowid, primary key (user_id, kind, id), checked kind and JSON ID, payload and storage timestamp |
| record_links | Distinct outgoing and incoming record keys include the same user_id. Source removal cascades its edges. Referenced targets must exist at commit. An inbound index supports deletion and rename checks. |
| record_counts | Insert/delete triggers maintain per-owner per-kind totals with a database limit of 50,000 each |
| changes | Last changed revision per key, indexed by owner and revision. A missing current record denotes deletion. |
| _sqlx_migrations | Version and checksum history, separate from the version 3 JSON format and IndexedDB schema 7 |

A direct SQL writer would bypass application semantics and the relationship projection. Do all live writes through the API. Recipe model, paint and faction links are live. Session model links are live. Captured recipe, paint and company details stay historical.

## Writes and synchronization

1. Authenticate the opaque cookie. Compare the displayed account with the session owner. Check schema and a strong, quoted numeric If-Match. Supply the last cache generation on writes. A stale account, schema or revision fails with 409. A missing or invalid revision fails with 428.
2. Read the account state and affected data on a consistent SQLite snapshot. Plain model edits fetch only referenced catalog IDs. New text and catalog edits load the account's catalog index. Only catalog changes revisit inbound dependents. An existing explicit ID cannot silently fall back to text. Ambiguous labels stay unresolved. Factions are scoped by game. A maker need not publish the selected game.
3. Validate submitted records against the six schemas. Preserve unknown quantities separately from zero. Check real calendar dates, UTF-16 string bounds, numbers, enums, unique IDs, image URL type, decoded JPEG framing and size, parent types and faction scopes. Browser validation in shared/data-schema.mjs provides early feedback. The Rust validator has independent enforcement. Keep them aligned with tests when adding fields.
4. Prepare changes and encode batches of up to 512 records outside the write transaction. Bulk operations use SQLite json_each with bound parameters. The process queues contending writers, starts BEGIN IMMEDIATE, checks the session again, and conditionally advances the revision. The entire batch, outgoing edges and change index commit together. Deferred target foreign keys permit reassignments or removal of dependent records in the same edit. Any failure rolls everything back.
5. Updated browsers request incremental PATCH and session responses. Apply the returned deletes, upserts, derived changes and new metadata in one Dexie transaction after checking the base revision and generation. Other browser tabs cannot advance the editor's saved revision. An uncertain outcome requires a reload. Portable export has its own streaming endpoint and never advances an editor.
6. At login, request changes since the last confirmed cache. History is compacted to the most recent version of each key and at most 128 revisions. Replacement, changes over 1,024 keys, expired history, more than 2,048 keys or 2 MiB of payloads to replay or an incompatible generation cause snapshot fallback for affected cursors. Restore revokes sessions and rotates cache generations. There is no offline write queue or automatic conflict merge.

The pool uses one to four connections, foreign keys, WAL, FULL synchronous durability, five seconds busy timeout and seven seconds pool acquisition timeout. SQLite work runs on SQLx workers. Password hashing and bulk validation/encoding use blocking workers. Requests have a 45-second Tower deadline, a 32-handler bound and a four-request collection bound. Login and admin JSON limits are 8 KiB, session commands 1 MiB, and record batches or account replacements 25 MiB. The server streams snapshots and v3 exports from a consistent read transaction, flushing after about 64 KiB or one larger record. A bounded channel limits read-ahead. Two streams can run at once, each with a 120-second deadline. Large collections still require sufficient browser memory and disk space for WAL growth during reads. The offline v3 importer validates batches and checks all relationships before commit.

## HTTP contract

All API responses use no-store. All writes require an exact allowed Origin, JSON content type and X-Quartermaster-Data-Schema. Use value 3. Protected requests require X-Quartermaster-Account except the initial GET /api/auth/me. A mismatch gives ACCOUNT_CHANGED. A 401 invalidates the local session. Data mutations require If-Match, for example `"7"`, and the current client sends X-Quartermaster-Generation and X-Quartermaster-Sync with value 1 for the latter. The ETag is the quoted revision. A successful save advances it once.

| Method and route | Behavior |
| --- | --- |
| GET /healthz, /readyz | Liveness and a database query respectively |
| GET /api/auth/status | needsSetup and requiresSetupToken |
| POST /api/auth/setup, /api/auth/login | username, password and setupToken for bootstrap. Return user and set the session cookie. |
| GET /api/auth/me, POST /api/auth/logout | Current user or session revocation |
| PUT /api/auth/password | currentPassword and password. Revoke all other sessions. |
| GET, POST /api/users | Administrator list or create member |
| PUT, DELETE /api/users/{id} | Administrator update password and/or disabled flag, or delete user and associated records. No administrator self-reset, self-disable or self-delete. A self-service change requires the current password at PUT /api/auth/password. |
| GET /api/data | Six arrays, revision, generation and initialized. Optional since and generation query parameters enable deltas. |
| GET /api/data/export | Stream a portable v3 JSON backup of the authenticated account. |
| POST /api/data/initialize | One-time seed. An intentionally cleared account stays initialized. |
| PUT, DELETE /api/data | Replace all arrays atomically or clear. Supports portable BhMS backup envelopes v1–3. |
| PATCH /api/data | Optional upsert and delete maps by kind, containing records and IDs respectively |
| PUT, DELETE /api/data/{kind}/{id} | Scoped record replacement or deletion |
| POST /api/data/{kind}/bulk | Object with records array |
| POST /api/painting-sessions | Validate model and optional recipe references, capture historical method and linked paint details, optionally change statuses and painted dates |

Delta example for deletion of one miniature, with a shortened illustration generation. Omitted kinds are unchanged. Without sync negotiation, mutations return snapshots for schema-3 clients. Initialization, replacement and clear always return full snapshots.

```json
{"baseRevision":7,"revision":8,"initialized":true,"generation":"abc123","changes":{"delete":{"entries":["model-1"]},"upsert":{}}}
```

## Defensive review and limits

The local regression suite exercises origin checks, role boundaries, stale writes, session revocation, data integrity and recovery. Independent penetration testing remains outside that coverage.

- Production requires an exact HTTPS origin and one direct proxy address. Host and X-Forwarded-Proto must agree with configuration. Caddy provides one client IP. Cross-site Fetch Metadata, absent Origin, non-JSON writes and requests missing the custom header are rejected. No cross-origin credentials are enabled. See [OWASP CSRF guidance](https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html).
- Fresh production setup requires an operator secret and rechecks emptiness under the write lock. Generate a random secret and remove it after setup. One-way token comparisons use fixed-size digests. Repeated setup fails.
- Argon2id uses 32 MiB, three passes, one lane, 16 random salt bytes and 32 output bytes. Two simultaneous workers hold permits through cancellation. Compare the [OWASP password storage guidance](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html) and measure hash time on the VPS.
- Random 32-byte session tokens are stored only as SHA-256 digests. Cookies use Secure in production, HttpOnly, SameSite=Lax, host-only scope and a 30-day absolute expiry. Disabled or expired sessions cannot authenticate. Password and account mutations recheck identity before committing.
- Login, setup, account management (including password changes) and data replacement each have independent limits of 30 requests per IP every 15 minutes. Each window table holds up to 4,096 keys and replaces the oldest window at capacity. Successful and malformed requests count against the IP budget. Restart clears the in-memory tables.
- A separate 15-minute window counts failed password checks for each trimmed, case-insensitive username, including unknown or disabled users. Subsequent well-formed logins wait 100, 200, 400, 800 and then at most 1,600 ms before verification. A successful sign-in clears the name's failure history. IP limits remain in effect. See [OWASP authentication guidance](https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html#account-lockout).
- Collection mutations acquire one of four permits before body buffering. Parsing and write preparation each hold a reference to the same permit inside the blocking task. Request cancellation releases the slot only after the last task exits. See [Tokio blocking task cancellation](https://docs.rs/tokio/latest/tokio/task/fn.spawn_blocking.html).
- CSV and XLSX parsing runs in a dedicated browser worker. The client terminates it on completion, failure, cancellation, page unmount or a 30-second timeout. XLSX inflation counts all emitted bytes in a 48 MiB budget, including attachments. The reader receives a rebuilt archive containing only inspected XML. XML inspection caps archive entries at 512, nesting at 128, elements at 3.5 million and total worksheet rows at 100,000. It rejects document types and counts the rectangular space implied by sparse cell coordinates. The parser also checks decoded text volume including repeated shared strings. See [OWASP file size guidance](https://cheatsheetseries.owasp.org/cheatsheets/File_Upload_Cheat_Sheet.html#upload-and-download-limits). Browser memory consumption includes the parsed objects and preview. The expanded-byte budget does not cap total heap usage.
- CSP allows same-origin scripts and fonts, inline styles for React, and local data/blob photos and workers. HSTS is enabled in production. Errors omit SQL, bodies and private values. HTTP tracing records status and duration. Protect reverse proxy and host logs separately.
- The host, browser profile and operator are trusted. SQLite and IndexedDB are unencrypted. Use protected directories, encrypted off-host backups and trusted client profiles. A large authorized account can consume disk and RAM. Set disk alerts and test photo-heavy workloads. Keep current backup copies outside the VPS.

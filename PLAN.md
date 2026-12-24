# BhMS 1.0 release checklist

## Release candidate 1 · 23 December 2026

The first production installation starts with an empty Rust database. Versioned SQLx migrations begin at `0001_initial.sql`. Production verification is still pending. See [architecture and API](ARCHITECTURE.md), [benchmarks](BENCHMARKS.md), [changes](CHANGELOG.md) and [the operator runbook](deploy/ORACLE_VPS.md).

## Implemented

- [x] One Rust service serves the React/Vite PWA and API. Preserve responsive layouts, preferences, themes, dashboard and cost reports.
- [x] Protect first setup, Argon2id credentials, session expiry and revocation, admin and member permissions, account isolation and operator recovery. Check origin and trusted proxy settings. Bound hashing jobs, request sizes and concurrency.
- [x] Validate collection, catalog, paint inventory, recipe images and painting history. Retain catalog link resolution, deletion guards, historical snapshots, optional model updates, duplicate matching and unknown quantities.
- [x] Keep XLSX and CSV imports, JSON versions 1–3, streaming snapshots and portable exports. Provide an offline account restore for large v3 exports.
- [x] Apply atomic batches, indexed account-scoped relationship checks, optimistic revisions, generation checks and incremental IndexedDB synchronization.
- [x] Refuse unsupported schema histories. Require explicit upgrades for existing databases, with a verified pre-upgrade snapshot and transactional SQLx changes. Invalidate sessions and cache generations on whole-database recovery.
- [x] Supply the non-root runtime image definition, loopback Compose configuration, Caddy example, backup timer, retention and optional encrypted off-host backup instructions.

## Verified locally

The release candidate passed rustfmt, Clippy with warnings denied, 19 Rust tests, 23 HTTP contract tests and 216 frontend and shared tests. The Windows release, production frontend and PWA built. Both Linux musl targets cross-compiled. Cargo audit used a cached advisory database.

The built spreadsheet worker read synthetic input and a large workbook in a Node worker harness with a 128 MiB old-generation heap limit. Tests cover oversized expanded files, sparse cell ranges, timeout and cancellation. A one-slot Rust cancellation test holds the only permit until the detached worker exits. Container memory pressure and browser heap behavior still need target-device validation.

The regression suite covers repeated startup, incorrect migration checksums, a simulated future upgrade, unavailable backups, transactional failure, account isolation, stale writes, delta fallback and relationship validation. A separate process drill covered operator recovery, restart and SQLite restore. A 45-recipe synthetic photo drill restored a 31,467,514-byte JSON file and verified both HTTP snapshot and export digests. See [the measurements](BENCHMARKS.md) for the full-load and bulk-import tradeoffs.

## Remaining release gates

1. Build and run the actual image on the selected Linux architecture. Check UID 1000 volume initialization, the read-only root filesystem, loopback publishing, bridge gateway, shutdown and reboot persistence. ARM64 execution and container limits are unverified.
2. Rehearse setup, backup, restore and rollback on isolated volumes. Confirm old cookies fail after restore. Compare dashboards, links, photos and exported records. Profile full loads, imports and concurrent writes with representative data.
3. Refresh Rust and npm dependency checks. Verify the HTTPS origin, proxy headers, certificate renewal, firewall rules and deployment configuration in a controlled environment. Repeat desktop, mobile, PWA refresh and multi-tab checks against the release image.
4. Verify scheduled backups and encrypted off-host recovery including independent credentials, retention, failure alerts, disk alerts and measured recovery time. Keep the instance private until these checks pass.

## Product scope retained

The server is authoritative. IndexedDB is an unencrypted disposable cache. The original browser-only migration path is deliberate JSON export and restore. Continue preserving source duplicates and one-for-one matching during import. Keep the recipe-first workflow separate from session logging. See [import review](IMPORT_REVIEW.md), [theme checks](THEME_VERIFICATION.md), [paint coverage](PAINT_PDF_COVERAGE.md) and [staged paint catalog research](PAINT_CATALOG_TODO.md). Live catalog scraping, offline writes, shared collections, public registration, automated merge resolution and multiple server processes remain out of scope.

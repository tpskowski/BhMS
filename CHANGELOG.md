# BhMS release notes

## 1.0.0-rc.1 · 23 December 2026

- Established the Rust and SQLite baseline for fresh installations. Accounts use Argon2id. Database history is verified before upgrades and operator recovery.
- Kept portable JSON v1–3, XLSX and CSV imports. Large v3 exports can be restored offline to a named account.
- Required current-password verification for administrator self-service, separated IP request budgets and added bounded delays after failed sign-ins.
- Kept collection concurrency limits active through cancellation. Added cancellable spreadsheet workers and limits on expanded files and worksheet dimensions.
- Added incremental saves and cache synchronization, streamed snapshots and exports, and transactional relationship checks.
- Documented rollback with a matching release image and a verified snapshot in an empty volume. Whole-database restore invalidates all sessions and forces a new cache snapshot.

See [the release checklist](PLAN.md) for verification status and [the runbook](deploy/ORACLE_VPS.md) for installation and recovery.

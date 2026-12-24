use crate::{backup, config::Paths};
use anyhow::{Context, Result, ensure};
use sqlx::migrate::Migrator;
use sqlx::{
    ConnectOptions, SqliteConnection, SqlitePool,
    sqlite::{SqliteConnectOptions, SqliteJournalMode, SqlitePoolOptions, SqliteSynchronous},
};
use std::{path::Path, time::Duration};
use tokio::fs;

static MIGRATIONS: Migrator = sqlx::migrate!("./migrations");

fn options(path: &Path) -> SqliteConnectOptions {
    SqliteConnectOptions::new()
        .filename(path)
        .foreign_keys(true)
        .row_buffer_size(2)
        .busy_timeout(Duration::from_secs(5))
        .disable_statement_logging()
}
pub async fn existing(path: &Path, readonly: bool) -> Result<SqliteConnection> {
    ensure!(fs::metadata(path).await?.is_file(), "database file missing");
    let mut db = options(path).read_only(readonly).connect().await?;
    pending(&mut db, &MIGRATIONS).await?;
    Ok(db)
}

// Operator commands must also reject foreign, pre-release or newer databases.
// Only an exact prefix of the embedded, forward-only SQLx history is supported.
async fn pending(db: &mut SqliteConnection, migrations: &Migrator) -> Result<bool> {
    let rows: Vec<(i64, bool, Vec<u8>)> =
        sqlx::query_as("SELECT version, success, checksum FROM _sqlx_migrations ORDER BY version")
            .fetch_all(db)
            .await
            .context("expected a versioned BhMS database")?;
    let mut expected = migrations.iter();
    ensure!(!rows.is_empty(), "missing database migration history");
    for (version, success, checksum) in rows {
        let known = expected
            .next()
            .context("database is newer than this version of BhMS")?;
        ensure!(
            success && version == known.version && checksum == known.checksum.as_ref(),
            "unsupported or incomplete BhMS migration at version {version}"
        );
    }
    Ok(expected.next().is_some())
}
pub async fn verify(conn: &mut SqliteConnection) -> Result<()> {
    let status: Vec<String> = sqlx::query_scalar("PRAGMA integrity_check")
        .fetch_all(&mut *conn)
        .await?;
    ensure!(status == ["ok"], "SQLite integrity check failed");
    ensure!(
        sqlx::query("PRAGMA foreign_key_check")
            .fetch_optional(&mut *conn)
            .await?
            .is_none(),
        "foreign key check failed"
    );
    let _: i64 = sqlx::query_scalar("SELECT count(*) FROM users")
        .fetch_one(&mut *conn)
        .await?;
    let _: i64 = sqlx::query_scalar("SELECT count(*) FROM records")
        .fetch_one(conn)
        .await?;
    Ok(())
}
pub async fn empty(conn: &mut SqliteConnection) -> Result<bool> {
    Ok(sqlx::query_scalar("SELECT NOT EXISTS(SELECT 1 FROM users)")
        .fetch_one(conn)
        .await?)
}
pub async fn open(paths: &Paths) -> Result<SqlitePool> {
    connect(paths, false, &MIGRATIONS).await
}

pub async fn migrate(paths: &Paths) -> Result<SqlitePool> {
    connect(paths, true, &MIGRATIONS).await
}

async fn connect(paths: &Paths, allow_upgrade: bool, migrations: &Migrator) -> Result<SqlitePool> {
    if let Some(parent) = paths.db.parent() {
        fs::create_dir_all(parent).await?;
    }
    let fresh = !fs::try_exists(&paths.db).await? || fs::metadata(&paths.db).await?.len() == 0;
    let upgrade = if fresh {
        false
    } else {
        let mut source = options(&paths.db).read_only(true).connect().await?;
        pending(&mut source, migrations).await?
    };
    if upgrade {
        ensure!(
            allow_upgrade,
            "pending database upgrade: stop the service and run bhms migrate"
        );
        backup::create(paths, true)
            .await
            .context("verified pre-migration backup required")?;
        tracing::info!("verified rollback backup created");
    }
    let pool = SqlitePoolOptions::new()
        .max_connections(4)
        .min_connections(1)
        .acquire_timeout(Duration::from_secs(7))
        .connect_with(
            options(&paths.db)
                .create_if_missing(fresh)
                .journal_mode(SqliteJournalMode::Wal)
                .synchronous(SqliteSynchronous::Full),
        )
        .await?;
    let mut tx = pool.begin_with("BEGIN IMMEDIATE").await?;
    if fresh || upgrade {
        migrations.run(&mut *tx).await?;
        verify(&mut tx).await?;
    }
    sqlx::query("DELETE FROM sessions WHERE expires_at<=?")
        .bind(crate::domain::millis())
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;
    Ok(pool)
}

#[cfg(test)]
mod tests {
    use super::*;
    use sqlx::{
        SqlSafeStr,
        migrate::{Migration, MigrationType},
    };

    fn next_migration(sql: &'static str) -> Migrator {
        let mut history: Vec<_> = MIGRATIONS.iter().cloned().collect();
        let next = history.last().map_or(1, |m| m.version + 1);
        history.push(Migration::new(
            next,
            "test upgrade".into(),
            MigrationType::Simple,
            sql.into_sql_str(),
            false,
        ));
        Migrator::with_migrations(history)
    }

    #[tokio::test]
    async fn upgrades_require_a_verified_backup_and_only_run_explicitly() -> Result<()> {
        let tmp = tempfile::tempdir()?;
        let paths = Paths {
            db: tmp.path().join("test.sqlite"),
            backups: tmp.path().join("backups"),
        };
        open(&paths).await?.close().await;
        let future = next_migration("CREATE TABLE extra(id INTEGER PRIMARY KEY)");
        for _ in 0..3 {
            assert!(connect(&paths, false, &future).await.is_err());
        }
        assert!(!fs::try_exists(&paths.backups).await?);
        let blocked = Paths {
            db: paths.db.clone(),
            backups: paths.db.clone(),
        };
        assert!(connect(&blocked, true, &future).await.is_err());
        let broken = next_migration(
            "CREATE TABLE extra(id INTEGER PRIMARY KEY); INSERT INTO missing_table VALUES (1)",
        );
        assert!(connect(&paths, true, &broken).await.is_err());
        open(&paths).await?.close().await;
        for _ in 0..3 {
            assert!(connect(&paths, false, &broken).await.is_err());
        }
        let mut files = fs::read_dir(&paths.backups).await?;
        let file = files.next_entry().await?.context("missing backup")?.path();
        assert!(files.next_entry().await?.is_none());
        let mut backup = existing(&file, true).await?;
        verify(&mut backup).await?;
        connect(&paths, true, &future).await?.close().await;
        connect(&paths, false, &future).await?.close().await;
        assert!(open(&paths).await.is_err());
        Ok(())
    }
}

use crate::{
    config::Paths,
    database::{existing, verify},
};
use anyhow::{Context, Result, ensure};
use sqlx::{Connection, SqliteConnection};
use std::path::{Path, PathBuf};
use tokio::fs;
use uuid::Uuid;

async fn copy(source: &Path, destination: &Path) -> Result<()> {
    let mut db = existing(source, true).await?;
    verify(&mut db).await?;
    sqlx::query("VACUUM INTO ?")
        .bind(destination.to_str().context("invalid destination")?)
        .execute(&mut db)
        .await?;
    db.close().await?;
    let mut check = existing(destination, true).await?;
    verify(&mut check).await?;
    check.close().await?;
    Ok(())
}
async fn publish(temp: &Path, target: &Path) -> Result<()> {
    fs::OpenOptions::new()
        .write(true)
        .open(temp)
        .await?
        .sync_all()
        .await?;
    // No replace, even if another operator raced our empty-directory check.
    #[cfg(windows)]
    {
        // create_new reserves the final name without trusting an existence test.
        let reservation = fs::OpenOptions::new()
            .create_new(true)
            .write(true)
            .open(target)
            .await?;
        drop(reservation);
        fs::rename(temp, target).await?;
    }
    #[cfg(not(windows))]
    {
        fs::hard_link(temp, target).await?;
        fs::remove_file(temp).await?;
    }
    #[cfg(unix)]
    fs::File::open(target.parent().context("missing parent")?)
        .await?
        .sync_all()
        .await?;
    Ok(())
}
pub async fn create(paths: &Paths, rollback: bool) -> Result<PathBuf> {
    let prefix = if rollback { "pre-migration" } else { "bhms" };
    snapshot(paths, prefix).await
}
async fn snapshot(paths: &Paths, prefix: &str) -> Result<PathBuf> {
    fs::create_dir_all(&paths.backups).await?;
    let name = format!(
        "{}-{}-{}",
        prefix,
        crate::domain::now().replace(['-', ':', '.'], ""),
        Uuid::new_v4().simple()
    );
    let tmp = paths.backups.join(format!(".{name}.partial"));
    let target = paths.backups.join(format!("{name}.sqlite"));
    copy(&paths.db, &tmp).await?;
    publish(&tmp, &target).await?;
    Ok(target)
}
async fn revoke(db: &mut SqliteConnection) -> Result<()> {
    let mut tx = db.begin().await?;
    sqlx::query("DELETE FROM sessions")
        .execute(&mut *tx)
        .await?;
    sqlx::query(
        "UPDATE account_data_state
         SET generation=lower(hex(randomblob(16))),sync_floor=revision",
    )
    .execute(&mut *tx)
    .await?;
    sqlx::query("DELETE FROM changes").execute(&mut *tx).await?;
    tx.commit().await?;
    Ok(())
}
pub async fn restore(paths: &Paths, source: &Path) -> Result<()> {
    let dir = paths.db.parent().context("missing parent")?;
    fs::create_dir_all(dir).await?;
    ensure!(
        fs::read_dir(dir).await?.next_entry().await?.is_none(),
        "restore requires an empty DATA_DIR"
    );
    // A closed backup may still have a WAL-mode header. Opening it
    // directly can require writable sidecars on a read-only import volume.
    // Only accept standalone snapshots, and let SQLite open our private copy.
    ensure!(
        fs::metadata(source).await?.is_file(),
        "expected a backup file"
    );
    for suffix in ["-wal", "-journal", "-shm"] {
        let mut sidecar = source.as_os_str().to_owned();
        sidecar.push(suffix);
        ensure!(
            !fs::try_exists(sidecar).await?,
            "restore requires a standalone SQLite backup without sidecars"
        );
    }
    let tmp = dir.join(format!("{}.partial", Uuid::new_v4()));
    let mut input = fs::File::open(source).await?;
    let mut output = fs::OpenOptions::new()
        .create_new(true)
        .write(true)
        .open(&tmp)
        .await?;
    tokio::io::copy(&mut input, &mut output).await?;
    output.sync_all().await?;
    drop(output);
    let mut check = existing(&tmp, false).await?;
    verify(&mut check).await?;
    revoke(&mut check).await?;
    verify(&mut check).await?;
    sqlx::query("PRAGMA journal_mode=DELETE")
        .execute(&mut check)
        .await?;
    check.close().await?;
    publish(&tmp, &paths.db).await
}

fn evictions(mut names: Vec<String>) -> Vec<String> {
    // Only the scheduled namespace belongs to automatic retention.
    names.retain(|name| {
        let Some(stem) = name
            .strip_prefix("scheduled-")
            .and_then(|s| s.strip_suffix(".sqlite"))
        else {
            return false;
        };
        let Some((stamp, id)) = stem.split_once('-') else {
            return false;
        };
        stamp.len() == 19
            && stamp.as_bytes()[8] == b'T'
            && stamp.ends_with('Z')
            && stamp
                .bytes()
                .enumerate()
                .all(|(i, b)| i == 8 || i == 18 || b.is_ascii_digit())
            && id.len() == 32
            && id.bytes().all(|b| b.is_ascii_hexdigit())
    });
    names.sort_unstable_by(|a, b| b.cmp(a));
    let mut days = std::collections::HashSet::new();
    names
        .into_iter()
        .filter(|n| !days.insert(n[10..18].to_owned()) || days.len() > 28)
        .collect()
}

pub async fn scheduled(paths: &Paths) -> Result<PathBuf> {
    let file = snapshot(paths, "scheduled").await?;
    let mut entries = fs::read_dir(&paths.backups).await?;
    let mut names = Vec::new();
    while let Some(entry) = entries.next_entry().await? {
        if entry.file_type().await?.is_file() {
            names.push(entry.file_name().to_string_lossy().into_owned());
        }
    }
    for name in evictions(names) {
        let candidate = paths.backups.join(name);
        if candidate != file {
            fs::remove_file(candidate).await?;
        }
    }
    Ok(file)
}

#[cfg(test)]
mod tests {
    #[test]
    fn retention_only_prunes_older_scheduled_copies() {
        let mut names: Vec<_> = (1..=30)
            .map(|d| {
                format!(
                    "scheduled-202609{d:02}T021500000Z-{}.sqlite",
                    "a".repeat(32)
                )
            })
            .collect();
        names.push(
            "pre-migration-20260901T021500000Z-00000000000000000000000000000000.sqlite".into(),
        );
        names.push("quartermaster-operator.sqlite".into());
        names.push("bhms-operator.sqlite".into());
        names.push("scheduled-personal.sqlite".into());
        names.push(format!(
            "scheduled-20260930T011500000Z-{}.sqlite",
            "b".repeat(32)
        ));
        let obsolete = super::evictions(names);
        assert_eq!(obsolete.len(), 3);
        assert!(
            obsolete
                .iter()
                .all(|name| name.starts_with("scheduled-202609"))
        );
    }
}

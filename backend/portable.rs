//! Offline, atomic import of the v3 JSON files produced by the web client.
//! The parser and SQLite writer exchange at most one queued batch of records.
use crate::{
    backup,
    catalog::Catalog,
    config::Paths,
    database,
    domain::{Changes, KINDS, Kind, field},
    repository::WritePlan,
    validation,
};
use anyhow::{Context, Result, ensure};
use serde::de::{DeserializeSeed, Deserializer, Error, MapAccess, SeqAccess, Visitor};
use serde_json::{Value, value::RawValue};
use std::{collections::HashSet, fmt, io::BufReader, path::Path};
use tokio::sync::mpsc;
use tokio_stream::StreamExt;

struct Envelope(mpsc::Sender<WritePlan>);
struct Records<'a> {
    kind: Kind,
    writer: &'a mpsc::Sender<WritePlan>,
}

impl<'de> Visitor<'de> for Envelope {
    type Value = ();
    fn expecting(&self, f: &mut fmt::Formatter) -> fmt::Result {
        f.write_str("a version 3 BhMS backup")
    }
    fn visit_map<A: MapAccess<'de>>(self, mut map: A) -> Result<(), A::Error> {
        let mut seen = HashSet::new();
        while let Some(key) = map.next_key::<String>()? {
            if !seen.insert(key.clone()) {
                return Err(A::Error::custom("duplicate field"));
            }
            let valid = match key.as_str() {
                "format" => map.next_value::<String>()? == "quartermaster-backup",
                "version" => map.next_value::<u64>()? == 3,
                "exportedAt" => validation::timestamp(&map.next_value::<String>()?),
                name => {
                    let kind = Kind::parse(name).map_err(A::Error::custom)?;
                    map.next_value_seed(Records {
                        kind,
                        writer: &self.0,
                    })?;
                    true
                }
            };
            if !valid {
                return Err(A::Error::custom("invalid v3 backup header"));
            }
        }
        if seen.len() != KINDS.len() + 3 {
            return Err(A::Error::custom("incomplete backup"));
        }
        Ok(())
    }
}

impl<'de> DeserializeSeed<'de> for Records<'_> {
    type Value = ();
    fn deserialize<D: Deserializer<'de>>(self, d: D) -> Result<(), D::Error> {
        d.deserialize_seq(self)
    }
}

impl Records<'_> {
    fn send(&self, rows: Vec<Value>) -> Result<()> {
        let mut changes = Changes::default();
        changes.upsert.insert(self.kind, rows);
        let plan = WritePlan::prepare(&changes, true)?;
        self.writer
            .blocking_send(plan)
            .map_err(|_| anyhow::anyhow!("restore stopped"))
    }
}
impl<'de> Visitor<'de> for Records<'_> {
    type Value = ();
    fn expecting(&self, f: &mut fmt::Formatter) -> fmt::Result {
        f.write_str("a record array")
    }
    fn visit_seq<A: SeqAccess<'de>>(self, mut seq: A) -> Result<(), A::Error> {
        let mut ids = HashSet::new();
        let mut rows = Vec::new();
        let mut bytes = 0;
        while let Some(raw) = seq.next_element::<Box<RawValue>>()? {
            let mut row: Value = serde_json::from_str(raw.get()).map_err(A::Error::custom)?;
            validation::record(self.kind, &mut row).map_err(A::Error::custom)?;
            if !ids.insert(field(&row, "id").to_owned()) || ids.len() > 50_000 {
                return Err(A::Error::custom("duplicate ID or record limit exceeded"));
            }
            rows.push(row);
            bytes += raw.get().len();
            if rows.len() >= 512 || bytes >= 1024 * 1024 {
                self.send(std::mem::take(&mut rows))
                    .map_err(A::Error::custom)?;
                bytes = 0;
            }
        }
        if !rows.is_empty() {
            self.send(rows).map_err(A::Error::custom)?;
        }
        Ok(())
    }
}

async fn check_catalog(db: &mut sqlx::SqliteConnection, uid: &str) -> Result<()> {
    let mut catalog = Vec::new();
    {
        let mut items = sqlx::query_scalar::<_, String>(
            "SELECT payload FROM records WHERE user_id=? AND kind='customCatalog'",
        )
        .bind(uid)
        .fetch(&mut *db);
        while let Some(value) = items.try_next().await? {
            catalog.push(serde_json::from_str(&value)?);
        }
    }
    let mut index = Catalog::checked(catalog)?;
    let mut rows = sqlx::query_as::<_, (String, String)>(
        "SELECT kind,payload FROM records WHERE user_id=? AND kind IN ('entries','paintRecipes')",
    )
    .bind(uid)
    .fetch(db);
    while let Some((name, payload)) = rows.try_next().await? {
        index.check_restored(Kind::parse(&name)?, serde_json::from_str(&payload)?)?;
    }
    Ok(())
}

pub async fn restore(paths: &Paths, user: &str, path: &Path) -> Result<()> {
    ensure!(
        tokio::fs::metadata(path).await?.is_file(),
        "expected a JSON file"
    );
    ensure!(
        tokio::fs::metadata(&paths.db).await?.is_file(),
        "missing database"
    );
    let pool = database::open(paths).await?;
    let mut tx = pool.begin_with("BEGIN IMMEDIATE").await?;
    let uid: String = sqlx::query_scalar("SELECT id FROM users WHERE username=? COLLATE NOCASE")
        .bind(user)
        .fetch_optional(&mut *tx)
        .await?
        .context("unknown account")?;
    let snapshot = backup::create(paths, false).await?;
    println!("Verified recovery snapshot {}", snapshot.display());

    let revision: i64 = sqlx::query_scalar(
        "UPDATE account_data_state SET revision=revision+1, sync_floor=revision+1,
         initialized=1, generation=lower(hex(randomblob(16)))
         WHERE user_id=? RETURNING revision",
    )
    .bind(&uid)
    .fetch_one(&mut *tx)
    .await?;
    for query in [
        "DELETE FROM sessions WHERE user_id=?",
        "DELETE FROM changes WHERE user_id=?",
        "DELETE FROM records WHERE user_id=?",
    ] {
        sqlx::query(query).bind(&uid).execute(&mut *tx).await?;
    }

    let (writer, mut batches) = mpsc::channel(1);
    let input = path.to_owned();
    let parser = tokio::task::spawn_blocking(move || -> Result<()> {
        let reader = BufReader::new(std::fs::File::open(input)?);
        let mut decoder = serde_json::Deserializer::from_reader(reader);
        (&mut decoder).deserialize_map(Envelope(writer))?;
        decoder.end()?;
        Ok(())
    });
    while let Some(plan) = batches.recv().await {
        plan.write_batches(&mut tx, &uid, revision, true).await?;
    }
    parser.await??;
    check_catalog(&mut tx, &uid).await?;
    database::verify(&mut tx).await?;
    tx.commit().await?;
    pool.close().await;
    println!("Account restored and its sessions revoked.");
    Ok(())
}

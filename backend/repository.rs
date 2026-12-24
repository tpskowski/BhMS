//! SQLite access for the six account-owned collections.
use crate::{
    domain::{Kind::*, *},
    error::{Result, bad, internal},
};
use serde_json::Value;
use sqlx::SqliteConnection;
use std::collections::{HashMap, HashSet};
use tokio_stream::StreamExt;

#[derive(sqlx::FromRow)]
pub struct Version {
    pub revision: i64,
    pub initialized: bool,
    pub generation: String,
    pub sync_floor: i64,
}

pub async fn version(db: &mut SqliteConnection, uid: &str) -> Result<Version> {
    Ok(sqlx::query_as(
        "SELECT revision,initialized,generation,sync_floor FROM account_data_state WHERE user_id=?",
    )
    .bind(uid)
    .fetch_one(db)
    .await?)
}
fn encode<T: serde::Serialize>(x: T) -> Result<String> {
    serde_json::to_string(&x).map_err(|_| internal())
}
fn decode(payload: &str) -> Result<Value> {
    serde_json::from_str(payload).map_err(|_| internal())
}
pub async fn selected(
    db: &mut SqliteConnection,
    uid: &str,
    kind: Kind,
    ids: &HashSet<&str>,
) -> Result<Vec<Value>> {
    if ids.is_empty() {
        return Ok(vec![]);
    }
    let json = encode(ids)?;
    let rows: Vec<String> = sqlx::query_scalar(
        "SELECT payload
             FROM records
             WHERE user_id=? AND kind=?
             AND id IN (SELECT value
             FROM json_each(?))",
    )
    .bind(uid)
    .bind(kind.name())
    .bind(json)
    .fetch_all(db)
    .await?;
    rows.iter().map(|s| decode(s)).collect()
}
pub async fn catalog_inputs(
    db: &mut SqliteConnection,
    uid: &str,
    c: &Changes,
) -> Result<(Vec<Value>, Data)> {
    let mut edited: HashSet<_> = c
        .upsert
        .get(&CustomCatalog)
        .into_iter()
        .flatten()
        .map(|r| field(r, "id"))
        .collect();
    edited.extend(
        c.delete
            .get(&CustomCatalog)
            .into_iter()
            .flatten()
            .map(String::as_str),
    );
    let entries = c.upsert.get(&Entries).into_iter().flatten();
    let recipes = c.upsert.get(&PaintRecipes).into_iter().flatten();
    let labels = entries.clone().any(|r| {
        CLASSIFICATIONS
            .iter()
            .any(|(name, key)| r.get(name).is_some() && r.get(key).is_none())
    }) || recipes.clone().any(|r| r.get("factionIds").is_none());
    let mut deps = Data::new();
    if !edited.is_empty() {
        let rows: Vec<String> = sqlx::query_scalar(
            "SELECT DISTINCT l.id
             FROM record_links l
             WHERE user_id=? AND target_kind='customCatalog'
             AND target_id IN (SELECT value
             FROM json_each(?))
             AND kind='entries'",
        )
        .bind(uid)
        .bind(encode(edited.iter().collect::<Vec<_>>())?)
        .fetch_all(&mut *db)
        .await?;
        let ids = rows.iter().map(String::as_str).collect();
        deps.insert(Entries, selected(db, uid, Entries, &ids).await?);

        // Recipes store faction IDs only. Renames need no rewrite, deletion
        // is FK-protected, and a type change needs only the inbound index.
        let non_factions: Vec<_> = c
            .upsert
            .get(&CustomCatalog)
            .into_iter()
            .flatten()
            .filter(|item| item["type"] != "faction")
            .map(|item| field(item, "id"))
            .collect();
        if !non_factions.is_empty() {
            let replaced: Vec<_> = recipes
                .clone()
                .map(|item| field(item, "id"))
                .chain(
                    c.delete
                        .get(&PaintRecipes)
                        .into_iter()
                        .flatten()
                        .map(String::as_str),
                )
                .collect();
            let invalid: bool = sqlx::query_scalar(
                "SELECT EXISTS(SELECT 1 FROM record_links
                 WHERE user_id=? AND target_kind='customCatalog' AND kind='paintRecipes'
                   AND target_id IN (SELECT value FROM json_each(?))
                   AND id NOT IN (SELECT value FROM json_each(?)))",
            )
            .bind(uid)
            .bind(encode(non_factions)?)
            .bind(encode(replaced)?)
            .fetch_one(&mut *db)
            .await?;
            if invalid {
                return Err(bad("A recipe still references this faction."));
            }
        }
    }
    let existing = if labels || !edited.is_empty() {
        let rows: Vec<String> = sqlx::query_scalar(
            "SELECT payload FROM records WHERE user_id=? AND kind='customCatalog'",
        )
        .bind(uid)
        .fetch_all(db)
        .await?;
        rows.iter().map(|s| decode(s)).collect::<Result<_>>()?
    } else {
        let mut ids = HashSet::new();
        for r in entries {
            for (_, key) in CLASSIFICATIONS {
                if let Some(id) = r[key].as_str() {
                    ids.insert(id);
                }
            }
        }
        for r in recipes {
            ids.extend(list(r, "factionIds").iter().filter_map(Value::as_str));
        }
        selected(db, uid, CustomCatalog, &ids).await?
    };
    Ok((existing, deps))
}

pub async fn indexed(
    db: &mut SqliteConnection,
    uid: &str,
    kind: Kind,
    ids: HashSet<&str>,
) -> Result<HashMap<String, Value>> {
    let rows = selected(db, uid, kind, &ids).await?;
    if rows.len() != ids.len() {
        return Err(bad("Choose linked records in this account."));
    }
    Ok(rows
        .into_iter()
        .map(|r| (field(&r, "id").into(), r))
        .collect())
}

// Bound statement count even for 50k imports. Encode batches before locking.
struct Batch {
    kind: Kind,
    ids: String,
    rows: Option<String>,
    links: Option<String>,
}
pub struct WritePlan {
    batches: Vec<Batch>,
    pub reset_history: bool,
}
impl WritePlan {
    pub fn prepare(c: &Changes, replace: bool) -> Result<Self> {
        let mut batches = Vec::new();
        for (&kind, ids) in &c.delete {
            if !ids.is_empty() {
                batches.push(Batch {
                    kind,
                    ids: encode(ids)?,
                    rows: None,
                    links: None,
                })
            }
        }
        for (&kind, rows) in &c.upsert {
            for chunk in rows.chunks(512) {
                let mut ids = Vec::with_capacity(chunk.len());
                let mut edges = Vec::new();
                for r in chunk {
                    let id = field(r, "id");
                    ids.push(id);
                    for (target, to) in links(kind, r) {
                        edges.push((id, target.name(), to));
                    }
                }
                batches.push(Batch {
                    kind,
                    ids: encode(ids)?,
                    rows: Some(encode(chunk)?),
                    links: if edges.is_empty() {
                        None
                    } else {
                        Some(encode(edges)?)
                    },
                });
            }
        }
        Ok(Self {
            batches,
            reset_history: replace || c.len() > 1024,
        })
    }
    pub async fn write(
        &self,
        db: &mut SqliteConnection,
        uid: &str,
        revision: i64,
        replace: bool,
    ) -> Result<()> {
        if replace {
            sqlx::query("DELETE FROM records WHERE user_id=?")
                .bind(uid)
                .execute(&mut *db)
                .await?;
        }
        if self.reset_history {
            sqlx::query("DELETE FROM changes WHERE user_id=?")
                .bind(uid)
                .execute(&mut *db)
                .await?;
        } else {
            sqlx::query("DELETE FROM changes WHERE user_id=? AND revision<=?")
                .bind(uid)
                .bind(revision - 128)
                .execute(&mut *db)
                .await?;
        }
        self.write_batches(db, uid, revision, replace).await
    }

    pub async fn write_batches(
        &self,
        db: &mut SqliteConnection,
        uid: &str,
        revision: i64,
        replace: bool,
    ) -> Result<()> {
        let timestamp = now();
        for batch in &self.batches {
            let kind = batch.kind.name();
            if let Some(rows) = &batch.rows {
                if !replace {
                    sqlx::query(
                        "DELETE
             FROM record_links
             WHERE user_id=? AND kind=?
             AND id IN (SELECT value
             FROM json_each(?))",
                    )
                    .bind(uid)
                    .bind(kind)
                    .bind(&batch.ids)
                    .execute(&mut *db)
                    .await?;
                }
                sqlx::query(
                    "INSERT INTO records(user_id,kind,id,payload,updated_at)
                     SELECT ?,?,json_extract(value,'$.id'),value,?
                     FROM json_each(?)
                     WHERE true
                     ON CONFLICT(user_id,kind,id) DO UPDATE
                     SET payload=excluded.payload,updated_at=excluded.updated_at",
                )
                .bind(uid)
                .bind(kind)
                .bind(&timestamp)
                .bind(rows)
                .execute(&mut *db)
                .await?;
                if let Some(edges) = &batch.links {
                    sqlx::query(
                        "INSERT INTO record_links
             SELECT ?,?,value->>0,value->>1,value->>2
             FROM json_each(?)
             WHERE true
             ON CONFLICT DO NOTHING",
                    )
                    .bind(uid)
                    .bind(kind)
                    .bind(edges)
                    .execute(&mut *db)
                    .await?;
                }
            } else {
                sqlx::query(
                    "DELETE
             FROM records
             WHERE user_id=? AND kind=?
             AND id IN (SELECT value
             FROM json_each(?))",
                )
                .bind(uid)
                .bind(kind)
                .bind(&batch.ids)
                .execute(&mut *db)
                .await?;
            }
            if !self.reset_history {
                sqlx::query(
                    "INSERT INTO changes
             SELECT ?,?,value,?
             FROM json_each(?)
             WHERE true
             ON CONFLICT(user_id,kind,id) DO UPDATE SET revision=excluded.revision",
                )
                .bind(uid)
                .bind(kind)
                .bind(revision)
                .bind(&batch.ids)
                .execute(&mut *db)
                .await?;
            }
        }
        Ok(())
    }
}

pub enum Snapshot {
    Account(Version),
    Portable,
}

// The response owns its read transaction until the final chunk. Never aggregate
// an account's JSON in SQLite or in the server process.
pub async fn stream_snapshot(
    mut tx: sqlx::Transaction<'static, sqlx::Sqlite>,
    uid: String,
    format: Snapshot,
    sender: &tokio::sync::mpsc::Sender<Result<String>>,
) -> Result<()> {
    let mut chunk = match format {
        Snapshot::Account(state) => format!(
            r#"{{"revision":{},"initialized":{},"generation":{}"#,
            state.revision,
            state.initialized,
            encode(&state.generation)?
        ),
        Snapshot::Portable => format!(
            r#"{{"format":"quartermaster-backup","version":3,"exportedAt":"{}""#,
            now()
        ),
    };
    for kind in KINDS {
        chunk.push_str(&format!(",\"{}\":[", kind.name()));
        let mut first = true;
        let mut rows = sqlx::query_scalar::<_, String>(
            "SELECT payload FROM records WHERE user_id=? AND kind=? ORDER BY id",
        )
        .bind(&uid)
        .bind(kind.name())
        .fetch(&mut *tx);
        while let Some(row) = rows.try_next().await? {
            if !first {
                chunk.push(',');
            }
            first = false;
            chunk.push_str(&row);
            if chunk.len() >= 64 * 1024 {
                sender
                    .send(Ok(std::mem::take(&mut chunk)))
                    .await
                    .map_err(|_| internal())?;
            }
        }
        chunk.push(']');
    }
    tx.commit().await?;
    chunk.push('}');
    sender.send(Ok(chunk)).await.map_err(|_| internal())
}

pub async fn since(db: &mut SqliteConnection, uid: &str, from: i64) -> Result<Option<Changes>> {
    // Measure the bounded candidate set before fetching any image or note.
    let (count, bytes): (i64, i64) = sqlx::query_as(
        "SELECT count(*),coalesce(sum(size),0) FROM (
           SELECT octet_length(c.id)+coalesce(octet_length(r.payload),0) AS size
           FROM changes c LEFT JOIN records r USING (user_id,kind,id)
           WHERE c.user_id=? AND c.revision>? LIMIT 2049
         )",
    )
    .bind(uid)
    .bind(from)
    .fetch_one(&mut *db)
    .await?;
    if count > 2048 || bytes > 2 * 1024 * 1024 {
        return Ok(None);
    }
    let rows: Vec<(String, String, Option<String>)> = sqlx::query_as(
        "SELECT c.kind,c.id,r.payload
             FROM changes c
             LEFT JOIN records r USING (user_id,kind,id)
             WHERE c.user_id=? AND c.revision>? LIMIT 2049",
    )
    .bind(uid)
    .bind(from)
    .fetch_all(db)
    .await?;
    let mut changes = Changes::default();
    for (name, id, payload) in rows {
        let kind = Kind::parse(&name)?;
        if let Some(payload) = payload {
            changes
                .upsert
                .entry(kind)
                .or_default()
                .push(decode(&payload)?)
        } else {
            changes.delete.entry(kind).or_default().push(id)
        }
    }
    Ok(Some(changes))
}

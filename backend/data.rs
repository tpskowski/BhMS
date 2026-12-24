use crate::{
    App,
    auth::{Principal, header},
    catalog,
    domain::*,
    error::*,
    painting,
    repository::{self, Snapshot, Version, WritePlan},
    validation,
};
use axum::{
    body::{Body, Bytes},
    extract::{Extension, Path, Query, State},
    http::{
        HeaderMap, StatusCode,
        header::{CONTENT_TYPE, ETAG},
    },
    response::{IntoResponse, Response},
};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::{collections::HashMap, sync::Arc};
use tokio::sync::{OwnedSemaphorePermit, Semaphore};

// Acquire before reading the request body. Each blocking stage shares the
// same slot until both the handler and any detached work have exited.
#[derive(Clone)]
pub struct CollectionPermit(Arc<OwnedSemaphorePermit>);

impl CollectionPermit {
    pub fn acquire(slots: &Arc<Semaphore>) -> Result<Self> {
        let permit = slots.clone().try_acquire_owned().map_err(|_| busy())?;
        Ok(Self(Arc::new(permit)))
    }

    async fn run<T: Send + 'static>(
        &self,
        work: impl FnOnce() -> Result<T> + Send + 'static,
    ) -> Result<T> {
        let permit = self.0.clone();
        background(move || {
            let _slot = permit;
            work()
        })
        .await
    }
}

#[derive(Deserialize)]
pub struct Cursor {
    since: Option<i64>,
    generation: Option<String>,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Delta<'a> {
    base_revision: i64,
    revision: i64,
    generation: &'a str,
    initialized: bool,
    changes: &'a Changes,
}
fn delta(state: &Version, from: i64, c: &Changes) -> Result<String> {
    serde_json::to_string(&Delta {
        base_revision: from,
        revision: state.revision,
        generation: &state.generation,
        initialized: state.initialized,
        changes: c,
    })
    .map_err(|_| internal())
}
fn response(body: Body, revision: i64) -> Response {
    (
        [
            (ETAG, format!("\"{revision}\"")),
            (CONTENT_TYPE, "application/json".to_owned()),
        ],
        body,
    )
        .into_response()
}
fn snapshot(
    tx: sqlx::Transaction<'static, sqlx::Sqlite>,
    uid: String,
    format: Snapshot,
    permit: tokio::sync::OwnedSemaphorePermit,
) -> Response {
    let revision = match &format {
        Snapshot::Account(state) => Some(state.revision),
        Snapshot::Portable => None,
    };
    let (sender, receiver) = tokio::sync::mpsc::channel(1);
    tokio::spawn(async move {
        let result = tokio::time::timeout(
            std::time::Duration::from_secs(120),
            repository::stream_snapshot(tx, uid, format, &sender),
        )
        .await;
        drop(permit);
        if !matches!(result, Ok(Ok(()))) && !sender.is_closed() {
            tracing::warn!("snapshot stream interrupted");
            let _ = sender.send(Err(internal())).await;
        }
    });
    let stream = tokio_stream::wrappers::ReceiverStream::new(receiver);
    let body = Body::from_stream(stream);
    match revision {
        Some(version) => response(body, version),
        None => ([(CONTENT_TYPE, "application/json")], body).into_response(),
    }
}

pub async fn export(
    State(app): State<App>,
    Extension(p): Extension<Principal>,
) -> Result<Response> {
    let permit = app
        .streams
        .clone()
        .try_acquire_owned()
        .map_err(|_| busy())?;
    let mut tx = app.pool.begin().await?;
    p.check(&mut tx).await?;
    Ok(snapshot(tx, p.user.id, Snapshot::Portable, permit))
}

pub async fn read(
    State(app): State<App>,
    Extension(p): Extension<Principal>,
    Query(cursor): Query<Cursor>,
) -> Result<Response> {
    let _slot = app.collections.try_acquire().map_err(|_| busy())?;
    let mut tx = app.pool.begin().await?;
    p.check(&mut tx).await?;
    let uid = &p.user.id;
    let state = repository::version(&mut tx, uid).await?;
    if let Some(from) = cursor.since
        && cursor.generation.as_ref() == Some(&state.generation)
        && state.initialized
        && (state.sync_floor..=state.revision).contains(&from)
        && let Some(changes) = repository::since(&mut tx, uid, from).await?
    {
        return Ok(response(
            delta(&state, from, &changes)?.into(),
            state.revision,
        ));
    }
    let permit = app
        .streams
        .clone()
        .try_acquire_owned()
        .map_err(|_| busy())?;
    Ok(snapshot(tx, uid.clone(), Snapshot::Account(state), permit))
}

enum Operation {
    Patch,
    Replace,
    Initialize,
    Clear,
    Log,
    Put(Kind, String),
    Delete(Kind, String),
    Bulk(Kind),
}
impl Operation {
    fn parse(&self, bytes: Bytes) -> Result<(Changes, catalog::Mode)> {
        let mut mode = if self.replaces() {
            catalog::Mode::Replace
        } else {
            catalog::Mode::Patch
        };
        let invalid = || bad("Invalid JSON or record structure.");
        let mut changes = Changes::default();
        match self {
            Self::Patch => changes = serde_json::from_slice(&bytes).map_err(|_| invalid())?,
            Self::Clear => changes.upsert = empty(),
            Self::Replace | Self::Initialize => {
                let mut input: Value = serde_json::from_slice(&bytes).map_err(|_| invalid())?;
                let obj = input.as_object_mut().ok_or_else(invalid)?;
                if validation::upgrade_backup(obj)? == Some(3) {
                    mode = catalog::Mode::PreserveLinks;
                }
                for kind in KINDS {
                    let Value::Array(items) = obj.remove(kind.name()).ok_or_else(invalid)? else {
                        return Err(invalid());
                    };
                    changes.upsert.insert(kind, items);
                }
                if !obj
                    .keys()
                    .all(|k| matches!(k.as_str(), "revision" | "initialized" | "generation"))
                {
                    return Err(invalid());
                }
            }
            Self::Put(kind, id) => {
                let value: Value = serde_json::from_slice(&bytes).map_err(|_| invalid())?;
                if value["id"] != *id {
                    return Err(bad("Record ID differs from URL."));
                }
                changes.upsert.insert(*kind, vec![value]);
            }
            Self::Bulk(kind) => {
                #[derive(Deserialize)]
                #[serde(deny_unknown_fields)]
                struct Bulk {
                    records: Vec<Value>,
                }
                let body: Bulk = serde_json::from_slice(&bytes).map_err(|_| invalid())?;
                changes.upsert.insert(*kind, body.records);
            }
            Self::Delete(kind, id) => {
                changes.delete.insert(*kind, vec![id.clone()]);
            }
            Self::Log => return Err(internal()),
        }
        changes.validate(self.replaces())?;
        Ok((changes, mode))
    }
    fn replaces(&self) -> bool {
        matches!(self, Self::Replace | Self::Initialize | Self::Clear)
    }
}
fn expected(h: &HeaderMap) -> Result<i64> {
    if header(h, "x-quartermaster-data-schema") != Some("3") {
        return Err(Error(
            StatusCode::CONFLICT,
            "SCHEMA_CHANGED",
            "Reload the app before saving.",
        ));
    }
    let tag = header(h, "if-match").unwrap_or_default();
    tag.strip_prefix('"')
        .and_then(|s| s.strip_suffix('"'))
        .and_then(|s| s.parse::<i64>().ok())
        .filter(|n| (0..9007199254740991).contains(n) && tag == format!("\"{n}\""))
        .ok_or(Error(
            StatusCode::PRECONDITION_REQUIRED,
            "PRECONDITION",
            "Load the account first (If-Match required).",
        ))
}
async fn mutate(
    app: App,
    permit: CollectionPermit,
    p: Principal,
    headers: HeaderMap,
    op: Operation,
    bytes: Bytes,
) -> Result<Response> {
    let from = expected(&headers)?;
    let uid = &p.user.id;
    let replace = op.replaces();
    let mut reader = app.pool.begin().await?;
    let mut state = repository::version(&mut reader, uid).await?;
    if state.revision != from
        || header(&headers, "x-quartermaster-generation").is_some_and(|s| s != state.generation)
    {
        return Err(conflict());
    }
    if matches!(op, Operation::Initialize) && state.initialized {
        return Err(bad("Account is already initialized."));
    }
    let (mut changes, mode) = if matches!(op, Operation::Log) {
        let command = permit
            .run(move || {
                let mut v =
                    serde_json::from_slice(&bytes).map_err(|_| bad("Invalid painting session."))?;
                validation::command(&mut v)?;
                Ok(v)
            })
            .await?;
        (
            painting::log(&mut reader, uid, command).await?,
            catalog::Mode::Patch,
        )
    } else {
        permit.run(move || op.parse(bytes)).await?
    };
    let (catalog, dependents) = if replace {
        (vec![], Data::new())
    } else {
        repository::catalog_inputs(&mut reader, uid, &changes).await?
    };
    reader.commit().await?;
    let incremental = !replace && header(&headers, "x-quartermaster-sync") == Some("1");
    state.revision += 1;
    state.initialized = true;
    let revision = state.revision;
    let (plan, body) = permit
        .run(move || {
            catalog::resolve(&mut changes, catalog, dependents, mode)?;
            let plan = WritePlan::prepare(&changes, replace)?;
            let body = if incremental {
                Some(delta(&state, from, &changes)?)
            } else {
                None
            };
            Ok((plan, body))
        })
        .await?;
    // Reserve response capacity before committing. Slow readers cannot
    // monopolize the connection pool or cause a post-commit capacity error.
    enum Reply {
        Delta(String),
        Snapshot(tokio::sync::OwnedSemaphorePermit),
    }
    let reply = match body {
        Some(body) => Reply::Delta(body),
        None => Reply::Snapshot(
            app.streams
                .clone()
                .try_acquire_owned()
                .map_err(|_| busy())?,
        ),
    };
    let _writer = app.writer.lock().await;
    let mut tx = app.pool.begin_with("BEGIN IMMEDIATE").await?;
    p.check(&mut tx).await?;
    let floor = if plan.reset_history {
        revision
    } else {
        revision - 128
    };
    let updated = sqlx::query(
        "UPDATE account_data_state SET initialized=1,revision=?,sync_floor=max(sync_floor,?)
             WHERE user_id=? AND revision=?",
    )
    .bind(revision)
    .bind(floor)
    .bind(uid)
    .bind(from)
    .execute(&mut *tx)
    .await?;
    if updated.rows_affected() != 1 {
        return Err(conflict());
    }
    plan.write(&mut tx, uid, revision, replace).await?;
    tx.commit().await?;
    match reply {
        Reply::Delta(body) => Ok(response(body.into(), revision)),
        Reply::Snapshot(permit) => {
            // Pin the committed version under the writer mutex, then release
            // it before streaming so the next writer can proceed in WAL mode.
            let mut reader = app.pool.begin().await?;
            let pinned = repository::version(&mut reader, uid).await?;
            if pinned.revision != revision {
                return Err(internal());
            }
            Ok(snapshot(
                reader,
                uid.clone(),
                Snapshot::Account(pinned),
                permit,
            ))
        }
    }
}
pub async fn write(
    State(app): State<App>,
    Extension(p): Extension<Principal>,
    Extension(permit): Extension<CollectionPermit>,
    Path(params): Path<HashMap<String, String>>,
    parts: axum::http::request::Parts,
    bytes: Bytes,
) -> Result<Response> {
    use axum::http::Method;
    let axum::http::request::Parts {
        method,
        uri,
        headers,
        ..
    } = parts;
    let op = if let Some(name) = params.get("kind") {
        let kind = Kind::parse(name).map_err(|_| missing())?;
        // The static bulk route also accepts a record literally named "bulk".
        let id = params.get("id").cloned().unwrap_or_else(|| "bulk".into());
        match method {
            Method::PUT => Operation::Put(kind, id),
            Method::DELETE => Operation::Delete(kind, id),
            Method::POST => Operation::Bulk(kind),
            _ => return Err(missing()),
        }
    } else {
        match (method, uri.path()) {
            (Method::PATCH, _) => Operation::Patch,
            (Method::PUT, _) => Operation::Replace,
            (Method::DELETE, _) => Operation::Clear,
            (Method::POST, "/api/data/initialize") => Operation::Initialize,
            (Method::POST, "/api/painting-sessions") => Operation::Log,
            _ => return Err(missing()),
        }
    };
    mutate(app, permit, p, headers, op, bytes).await
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::Duration;

    #[tokio::test]
    async fn cancelled_request_keeps_slot_until_blocking_work_exits() -> anyhow::Result<()> {
        let slots = Arc::new(Semaphore::new(1));
        let permit = CollectionPermit::acquire(&slots)?;
        let (started, ready) = tokio::sync::oneshot::channel();
        let (release, wait) = std::sync::mpsc::channel();
        let handler = tokio::spawn(async move {
            permit
                .run(move || {
                    started.send(()).map_err(|_| internal())?;
                    wait.recv_timeout(Duration::from_secs(5))
                        .map_err(|_| internal())
                })
                .await
        });
        ready.await?;
        handler.abort();
        assert!(handler.await.is_err_and(|e| e.is_cancelled()));
        assert!(CollectionPermit::acquire(&slots).is_err());
        release.send(())?;
        let _slot = tokio::time::timeout(Duration::from_secs(2), slots.acquire()).await??;
        Ok(())
    }
}

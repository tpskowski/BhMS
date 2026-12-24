use crate::{
    App,
    auth::{self, Credentials, Principal},
    domain::now,
    error::*,
};
use axum::{
    Json,
    extract::{Extension, Path, State},
    http::StatusCode,
};
use serde::Serialize;
use serde_json::{Value, json};
use sqlx::SqliteConnection;
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
#[derive(sqlx::FromRow)]
struct Managed {
    id: String,
    username: String,
    role: auth::Role,
    disabled: bool,
    created_at: String,
}

async fn account(db: &mut SqliteConnection, id: &str) -> Result<Json<Value>> {
    let user: Managed =
        sqlx::query_as("SELECT id,username,role,disabled,created_at FROM users WHERE id=?")
            .bind(id)
            .fetch_optional(db)
            .await?
            .ok_or_else(missing)?;
    Ok(Json(json!({"user":user})))
}
pub async fn list(
    State(app): State<App>,
    Extension(p): Extension<Principal>,
) -> Result<Json<Value>> {
    p.admin()?;
    let users: Vec<Managed> = sqlx::query_as(
        "SELECT id,username,role,disabled,created_at FROM users ORDER BY username COLLATE NOCASE",
    )
    .fetch_all(&app.pool)
    .await?;
    Ok(Json(json!({"users":users})))
}
pub async fn create(
    State(app): State<App>,
    Extension(p): Extension<Principal>,
    Json(input): Json<Credentials>,
) -> Result<(StatusCode, Json<Value>)> {
    p.admin()?;
    let (user, hash) = input.prepare(&app, auth::Role::Member).await?;
    let _writer = app.writer.lock().await;
    let mut tx = app.pool.begin_with("BEGIN IMMEDIATE").await?;
    p.check(&mut tx).await?;
    auth::insert(&mut tx, &user, &hash).await?;
    let response = account(&mut tx, &user.id).await?;
    tx.commit().await?;
    Ok((StatusCode::CREATED, response))
}
pub async fn update(
    State(app): State<App>,
    Extension(p): Extension<Principal>,
    Path(id): Path<String>,
    Json(input): Json<Value>,
) -> Result<Json<Value>> {
    p.admin()?;
    if !input.as_object().is_some_and(|o| {
        !o.is_empty()
            && o.keys()
                .all(|k| matches!(k.as_str(), "disabled" | "password"))
    }) {
        return Err(bad("Invalid account update."));
    }
    if id == p.user.id && input.get("password").is_some() {
        return Err(bad(
            "Use Change your password and enter your current password.",
        ));
    }
    let disabled = input
        .get("disabled")
        .map(|v| v.as_bool().ok_or(bad("Disabled must be a boolean.")))
        .transpose()?;
    if disabled == Some(true) && id == p.user.id {
        return Err(bad("You cannot disable your own account."));
    }
    let hash = match input.get("password") {
        Some(v) => Some(
            app.passwords
                .hash(v.as_str().ok_or(bad("Invalid password."))?.to_owned())
                .await?,
        ),
        None => None,
    };
    let _writer = app.writer.lock().await;
    let mut tx = app.pool.begin_with("BEGIN IMMEDIATE").await?;
    p.check(&mut tx).await?;
    sqlx::query(
        "UPDATE users SET password_hash=coalesce(?,password_hash),
         disabled=coalesce(?,disabled),updated_at=? WHERE id=?",
    )
    .bind(&hash)
    .bind(disabled)
    .bind(now())
    .bind(&id)
    .execute(&mut *tx)
    .await?;
    if hash.is_some() || disabled == Some(true) {
        sqlx::query("DELETE FROM sessions WHERE user_id=?")
            .bind(&id)
            .execute(&mut *tx)
            .await?;
    }
    let result = account(&mut tx, &id).await?;
    tx.commit().await?;
    Ok(result)
}
pub async fn delete(
    State(app): State<App>,
    Extension(p): Extension<Principal>,
    Path(id): Path<String>,
) -> Result<StatusCode> {
    p.admin()?;
    if id == p.user.id {
        return Err(bad("You cannot delete your own account."));
    }
    let _writer = app.writer.lock().await;
    let mut tx = app.pool.begin_with("BEGIN IMMEDIATE").await?;
    p.check(&mut tx).await?;
    if sqlx::query("DELETE FROM users WHERE id=?")
        .bind(id)
        .execute(&mut *tx)
        .await?
        .rows_affected()
        == 0
    {
        return Err(missing());
    }
    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}

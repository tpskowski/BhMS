use crate::{
    App,
    domain::{millis, now},
    error::*,
    password::{self, random},
};
use axum::{
    Json,
    extract::{Extension, Request, State},
    http::{HeaderMap, StatusCode, header::SET_COOKIE},
    middleware::Next,
    response::{IntoResponse, Response},
};
use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use sqlx::SqliteConnection;
use subtle::ConstantTimeEq;

pub fn digest(value: &str) -> String {
    format!("{:x}", Sha256::digest(value.as_bytes()))
}
#[derive(Clone, Copy, PartialEq, Eq, Serialize, sqlx::Type)]
#[serde(rename_all = "lowercase")]
#[sqlx(type_name = "TEXT", rename_all = "lowercase")]
pub enum Role {
    Admin,
    Member,
}

#[derive(Clone, Serialize, sqlx::FromRow)]
pub struct User {
    pub id: String,
    pub username: String,
    pub role: Role,
}

#[derive(Clone)]
pub struct Principal {
    pub user: User,
    pub hash: String,
}

impl Principal {
    pub fn admin(&self) -> Result<()> {
        if self.user.role != Role::Admin {
            return Err(forbidden());
        }
        Ok(())
    }
    pub async fn check(&self, db: &mut SqliteConnection) -> Result<()> {
        let valid: bool = sqlx::query_scalar(
            "SELECT EXISTS(SELECT 1
             FROM sessions s JOIN users u ON u.id=s.user_id
             WHERE s.id_hash=? AND u.id=? AND u.role=? AND u.disabled=0 AND expires_at>?)",
        )
        .bind(&self.hash)
        .bind(&self.user.id)
        .bind(self.user.role)
        .bind(millis())
        .fetch_one(db)
        .await?;
        if !valid {
            return Err(expired());
        }
        Ok(())
    }
}
pub fn header<'a>(headers: &'a HeaderMap, key: &str) -> Option<&'a str> {
    headers.get(key)?.to_str().ok()
}
pub async fn authenticate(
    State(app): State<App>,
    mut req: Request,
    next: Next,
) -> Result<Response> {
    let h = req.headers();
    let token = header(h, "cookie")
        .and_then(|s| {
            s.split(';')
                .find_map(|p| p.trim().strip_prefix("quartermaster_session="))
        })
        .filter(|s| s.len() == 43)
        .ok_or_else(expired)?;
    let hash = digest(token);
    let user: User = sqlx::query_as(
        "SELECT u.id,u.username,u.role
             FROM sessions s JOIN users u ON u.id=s.user_id
             WHERE id_hash=? AND expires_at>? AND disabled=0",
    )
    .bind(&hash)
    .bind(millis())
    .fetch_optional(&app.pool)
    .await?
    .ok_or_else(expired)?;
    let expected = header(h, "x-quartermaster-account");
    if (req.uri().path() != "/api/auth/me" || h.contains_key("x-quartermaster-account"))
        && expected != Some(&user.id)
    {
        return Err(Error(
            StatusCode::CONFLICT,
            "ACCOUNT_CHANGED",
            "The signed-in account changed. Reload before continuing.",
        ));
    }
    req.extensions_mut().insert(Principal { user, hash });
    Ok(next.run(req).await)
}
pub async fn me(Extension(p): Extension<Principal>) -> Json<Value> {
    Json(json!({"user":p.user}))
}
pub async fn status(State(app): State<App>) -> Result<Json<Value>> {
    let empty: bool = sqlx::query_scalar("SELECT NOT EXISTS(SELECT 1 FROM users)")
        .fetch_one(&app.pool)
        .await?;
    Ok(Json(
        json!({"needsSetup":empty,"requiresSetupToken":!app.config.setup.is_empty()}),
    ))
}
fn cookie(app: &App, token: &str) -> String {
    format!(
        "quartermaster_session={token}; Path=/; HttpOnly; SameSite=Lax; Max-Age={}{}",
        if token.is_empty() { 0 } else { 2592000 },
        if app.config.production {
            "; Secure"
        } else {
            ""
        }
    )
}
async fn issue(
    app: &App,
    db: &mut SqliteConnection,
    user: &User,
    status: StatusCode,
) -> Result<Response> {
    let token = URL_SAFE_NO_PAD.encode(random::<32>()?);
    let created = millis();
    sqlx::query("DELETE FROM sessions WHERE expires_at<=?")
        .bind(created)
        .execute(&mut *db)
        .await?;
    sqlx::query(
        "INSERT INTO sessions(id_hash,user_id,created_at,expires_at)
             VALUES(?,?,?,?)",
    )
    .bind(digest(&token))
    .bind(&user.id)
    .bind(created)
    .bind(created + 2592000000)
    .execute(db)
    .await?;
    Ok((
        status,
        [(SET_COOKIE, cookie(app, &token))],
        Json(json!({"user":user})),
    )
        .into_response())
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Credentials {
    username: String,
    password: String,
    #[serde(default)]
    setup_token: String,
}
impl Credentials {
    fn valid(&self) -> bool {
        let name = self.username.trim();
        (3..=40).contains(&name.len())
            && name
                .bytes()
                .all(|c| c.is_ascii_alphanumeric() || b"._-".contains(&c))
            && password::validate(&self.password).is_ok()
    }
    pub async fn prepare(self, app: &App, role: Role) -> Result<(User, String)> {
        if !self.valid() {
            return Err(bad(
                "Use a 3–40 character username (letters, numbers, . _ -) and a 12–200 character password.",
            ));
        }
        let hash = app.passwords.hash(self.password).await?;
        Ok((
            User {
                id: uuid::Uuid::new_v4().simple().to_string(),
                username: self.username.trim().into(),
                role,
            },
            hash,
        ))
    }
}
pub async fn insert(db: &mut SqliteConnection, user: &User, hash: &str) -> Result<()> {
    let time = now();
    let result = sqlx::query(
        "INSERT INTO users(id,username,password_hash,role,created_at,updated_at)
             VALUES(?,?,?,?,?,?)",
    )
    .bind(&user.id)
    .bind(&user.username)
    .bind(hash)
    .bind(user.role)
    .bind(&time)
    .bind(&time)
    .execute(&mut *db)
    .await;
    if let Err(e) = result {
        if e.as_database_error()
            .is_some_and(|d| d.is_unique_violation())
        {
            return Err(Error(
                StatusCode::CONFLICT,
                "DUPLICATE",
                "Username already in use.",
            ));
        }
        return Err(e.into());
    }
    sqlx::query("INSERT INTO account_data_state(user_id) VALUES(?)")
        .bind(&user.id)
        .execute(db)
        .await?;
    Ok(())
}
pub async fn setup(State(app): State<App>, Json(input): Json<Credentials>) -> Result<Response> {
    let closed = || {
        Error(
            StatusCode::CONFLICT,
            "SETUP_CLOSED",
            "Setup is already complete.",
        )
    };
    if sqlx::query_scalar::<_, bool>("SELECT EXISTS(SELECT 1 FROM users)")
        .fetch_one(&app.pool)
        .await?
    {
        return Err(closed());
    }
    if !app.config.setup.is_empty()
        && !bool::from(
            digest(&input.setup_token)
                .as_bytes()
                .ct_eq(digest(&app.config.setup).as_bytes()),
        )
    {
        return Err(forbidden());
    }
    let (user, hash) = input.prepare(&app, Role::Admin).await?;
    let _writer = app.writer.lock().await;
    let mut tx = app.pool.begin_with("BEGIN IMMEDIATE").await?;
    if sqlx::query_scalar::<_, bool>("SELECT EXISTS(SELECT 1 FROM users)")
        .fetch_one(&mut *tx)
        .await?
    {
        return Err(closed());
    }
    insert(&mut tx, &user, &hash).await?;
    let response = issue(&app, &mut tx, &user, StatusCode::CREATED).await?;
    tx.commit().await?;
    Ok(response)
}
pub async fn login(State(app): State<App>, Json(input): Json<Credentials>) -> Result<Response> {
    let denied = || {
        Error(
            StatusCode::UNAUTHORIZED,
            "LOGIN_FAILED",
            "Username or password was not accepted.",
        )
    };
    let name = input.username.trim();
    if !input.valid() {
        return Err(denied());
    }
    let key = name.to_ascii_lowercase();
    // Back off before borrowing database or hashing capacity. A name
    // alone can never deny a login, even after repeated failures.
    let delay = app.attempts.delay(&key)?;
    if !delay.is_zero() {
        tokio::time::sleep(delay).await;
    }
    let row: Option<(String, String)> = sqlx::query_as(
        "SELECT id,password_hash FROM users WHERE username=? COLLATE NOCASE AND disabled=0",
    )
    .bind(name)
    .fetch_optional(&app.pool)
    .await?;
    if !app
        .passwords
        .verify(input.password, row.as_ref().map(|(_, h)| h.clone()))
        .await?
    {
        app.attempts.failed(key)?;
        return Err(denied());
    }
    let (id, old) = row.ok_or_else(denied)?;
    let _writer = app.writer.lock().await;
    let mut tx = app.pool.begin_with("BEGIN IMMEDIATE").await?;
    let user: User = sqlx::query_as(
        "SELECT id,username,role FROM users WHERE id=? AND disabled=0 AND password_hash=?",
    )
    .bind(&id)
    .bind(old)
    .fetch_optional(&mut *tx)
    .await?
    .ok_or_else(denied)?;
    let result = issue(&app, &mut tx, &user, StatusCode::OK).await?;
    tx.commit().await?;
    app.attempts.succeeded(&key)?;
    Ok(result)
}
pub async fn logout(
    State(app): State<App>,
    Extension(p): Extension<Principal>,
) -> Result<Response> {
    sqlx::query("DELETE FROM sessions WHERE id_hash=?")
        .bind(p.hash)
        .execute(&app.pool)
        .await?;
    Ok((StatusCode::NO_CONTENT, [(SET_COOKIE, cookie(&app, ""))]).into_response())
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ChangePassword {
    current_password: String,
    password: String,
}
pub async fn change(
    State(app): State<App>,
    Extension(p): Extension<Principal>,
    Json(input): Json<ChangePassword>,
) -> Result<StatusCode> {
    let old: String = sqlx::query_scalar("SELECT password_hash FROM users WHERE id=?")
        .bind(&p.user.id)
        .fetch_optional(&app.pool)
        .await?
        .ok_or_else(expired)?;
    if password::validate(&input.current_password).is_err()
        || !app
            .passwords
            .verify(input.current_password, Some(old.clone()))
            .await?
    {
        return Err(bad("Current password is incorrect."));
    }
    let hash = app.passwords.hash(input.password).await?;
    let _writer = app.writer.lock().await;
    let mut tx = app.pool.begin_with("BEGIN IMMEDIATE").await?;
    p.check(&mut tx).await?;
    let result = sqlx::query(
        "UPDATE users SET password_hash=?,updated_at=?
             WHERE id=? AND password_hash=?",
    )
    .bind(hash)
    .bind(now())
    .bind(&p.user.id)
    .bind(old)
    .execute(&mut *tx)
    .await?;
    if result.rows_affected() != 1 {
        return Err(expired());
    }
    sqlx::query("DELETE FROM sessions WHERE user_id=? AND id_hash<>?")
        .bind(p.user.id)
        .bind(p.hash)
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}

use super::*;
use axum::{
    Router,
    body::{Body, to_bytes},
    extract::ConnectInfo,
    http::{HeaderMap, Request},
};
use serde_json::{Value, json};
use sqlx::Connection;
use tempfile::TempDir;
use tower::ServiceExt;

const PASS: &str = "dummy test passphrase";
const TOKEN: &str = "dummy-operator-token-with-at-least-32-chars";
const STAMP: &str = "2026-09-26T12:00:00.000Z";

fn paths(t: &TempDir) -> Paths {
    Paths {
        db: t.path().join("data/quartermaster.sqlite"),
        backups: t.path().join("backups"),
    }
}
fn model(id: &str) -> Value {
    json!({"id":id,"name":"Test","quantity":"?","category":"miniature","ownership":"owned","hobbyStatus":"primed","createdAt":STAMP,"updatedAt":STAMP})
}
fn item(id: &str, typ: &str, name: &str) -> Value {
    json!({"id":id,"type":typ,"value":name,"source":"user","createdAt":STAMP,"updatedAt":STAMP})
}
fn account(name: &str) -> Value {
    json!({"username":name,"password":PASS})
}
fn example() -> Value {
    let mut entry = model("m");
    entry["boxedSet"] = json!("  Set  ");
    entry["manufacturer"] = json!("Maker");
    entry["gameSystem"] = json!("Game");
    entry["faction"] = json!("Guard");
    json!({"entries":[entry],"customCatalog":[],"paintCompanies":[{"id":"c","name":"Company","source":"user","createdAt":STAMP,"updatedAt":STAMP}],
 "paints":[{"id":"p","name":"Red","stock":"reference","quantity":0,"companyId":"c","createdAt":STAMP,"updatedAt":STAMP}],
 "paintRecipes":[{"id":"r","name":"Armour","steps":[{"id":"s","area":"","technique":"Wash","paintId":"p","section":"Body"}],"image":{"dataUrl":"data:image/jpeg;base64,/9j/2Q==","alt":"Test"},"modelIds":["m"],"factions":["Guard"],"createdAt":STAMP,"updatedAt":STAMP}],
 "paintingSessions":[]})
}
#[derive(Default, Clone)]
struct Client {
    cookie: String,
    uid: String,
}
struct Reply {
    status: u16,
    v: Value,
    h: HeaderMap,
}
impl Reply {
    fn client(&self) -> Result<Client> {
        Ok(Client {
            cookie: self.h["set-cookie"]
                .to_str()?
                .split(';')
                .next()
                .unwrap_or_default()
                .into(),
            uid: domain::field(&self.v["user"], "id").to_owned(),
        })
    }
}
struct Site {
    router: Router,
    attempts: Arc<throttle::Attempts>,
    pool: SqlitePool,
    _dir: TempDir,
}
impl Site {
    async fn new() -> Result<Self> {
        let t = tempfile::tempdir()?;
        let pool = database::open(&paths(&t)).await?;
        let cfg = Config {
            bind: "127.0.0.1:3003".parse()?,
            production: true,
            origin: "https://qm.test".into(),
            proxy: Some("127.0.0.1".parse()?),
            setup: TOKEN.into(),
        };
        let app = App::new(cfg, pool.clone());
        let attempts = app.attempts.clone();
        let router = http::router(app);
        Ok(Self {
            router,
            attempts,
            pool,
            _dir: t,
        })
    }
    async fn send(
        &self,
        c: &Client,
        method: &str,
        path: &str,
        body: Value,
        rev: i64,
    ) -> Result<Reply> {
        let mut req = Request::builder()
            .uri(path)
            .method(method)
            .extension(ConnectInfo("127.0.0.1:1234".parse::<SocketAddr>()?))
            .header("host", "qm.test")
            .header("origin", "https://qm.test")
            .header("x-forwarded-proto", "https")
            .header("x-forwarded-for", "192.0.2.1")
            .header("content-type", "application/json")
            .header("x-quartermaster-data-schema", "3")
            .header("x-quartermaster-sync", "1");
        if !c.uid.is_empty() {
            req = req
                .header("cookie", &c.cookie)
                .header("x-quartermaster-account", &c.uid);
        }
        if rev >= 0 {
            req = req.header("if-match", format!("\"{rev}\""));
        }
        let mut request = req.body(Body::from(body.to_string()))?;
        match rev {
            -2 => {
                request.headers_mut().remove("origin");
            }
            -3 => {
                request
                    .headers_mut()
                    .insert("origin", "https://other.test".parse()?);
            }
            -4 => {
                request
                    .headers_mut()
                    .insert("x-quartermaster-data-schema", "2".parse()?);
            }
            -5 => {
                request
                    .extensions_mut()
                    .insert(ConnectInfo("127.0.0.2:1234".parse::<SocketAddr>()?));
            }
            -6 => {
                *request.body_mut() = Body::from("{");
            }
            -7 => {
                request.headers_mut().insert("if-match", "\"0\"".parse()?);
                request
                    .headers_mut()
                    .insert("x-quartermaster-generation", "stale".parse()?);
            }
            -8 => {
                request
                    .headers_mut()
                    .insert("x-forwarded-for", "192.0.2.2".parse()?);
            }
            _ => {}
        }
        let (parts, body) = self.router.clone().oneshot(request).await?.into_parts();
        assert_eq!(parts.headers["cache-control"], "no-store");
        assert!(parts.headers.contains_key("content-security-policy"));
        let bytes = to_bytes(body, 30 * 1024 * 1024).await?;
        let v = if bytes.is_empty() {
            Value::Null
        } else {
            serde_json::from_slice(&bytes)?
        };
        Ok(Reply {
            status: parts.status.as_u16(),
            v,
            h: parts.headers,
        })
    }
    async fn admin(&self) -> Result<Client> {
        let r = self
            .send(
                &Client::default(),
                "POST",
                "/api/auth/setup",
                json!({"username":"admin","password":PASS,"setupToken":TOKEN}),
                -1,
            )
            .await?;
        assert_eq!(r.status, 201, "{}", r.v);
        assert_eq!(r.v["user"]["role"], "admin");
        let cookie = r.h["set-cookie"].to_str()?;
        for token in ["Secure", "HttpOnly", "SameSite=Lax", "Path=/"] {
            assert!(cookie.contains(token))
        }
        r.client()
    }
    async fn login(&self, name: &str) -> Result<Client> {
        let r = self
            .send(
                &Client::default(),
                "POST",
                "/api/auth/login",
                account(name),
                -1,
            )
            .await?;
        assert_eq!(r.status, 200);
        r.client()
    }
    async fn get(&self, c: &Client) -> Result<Value> {
        let r = self.send(c, "GET", "/api/data", Value::Null, -1).await?;
        assert_eq!(r.status, 200);
        Ok(r.v)
    }
    async fn patch(&self, c: &Client, changes: Value, rev: i64) -> Result<Reply> {
        self.send(c, "PATCH", "/api/data", changes, rev).await
    }
}
#[tokio::test]
async fn bootstrap_origin_cookie_and_limits() -> Result<()> {
    let s = Site::new().await?;
    let anon = Client::default();
    let cfg = Config {
        bind: "127.0.0.1:1".parse()?,
        production: true,
        origin: String::new(),
        proxy: None,
        setup: String::new(),
    };
    assert!(cfg.validate_setup(true).is_err());
    cfg.validate_setup(false)?;
    assert_eq!(
        s.send(&anon, "GET", "/api/auth/status", Value::Null, -1)
            .await?
            .v,
        json!({"needsSetup":true,"requiresSetupToken":true})
    );
    for (variant, status) in [(-2, 403), (-3, 403), (-5, 403), (-6, 400), (-1, 403)] {
        assert_eq!(
            s.send(&anon, "POST", "/api/auth/setup", account("admin"), variant)
                .await?
                .status,
            status
        );
    }
    assert_eq!(
        s.send(
            &anon,
            "POST",
            "/api/auth/setup",
            json!({"username":"admin","password":"short","setupToken":TOKEN}),
            -1
        )
        .await?
        .status,
        400
    );
    assert_eq!(
        s.send(
            &anon,
            "POST",
            "/api/auth/login",
            json!({"username":"a".repeat(9000)}),
            -1
        )
        .await?
        .status,
        413
    );
    let c = s.admin().await?;
    assert_eq!(
        s.send(&anon, "POST", "/api/auth/setup", account("admin"), -1)
            .await?
            .status,
        409
    );
    assert_eq!(
        s.send(
            &Client {
                uid: c.uid.clone(),
                cookie: "quartermaster_session=%ZZ".into()
            },
            "GET",
            "/api/data",
            Value::Null,
            -1
        )
        .await?
        .status,
        401
    );
    let hash: String = sqlx::query_scalar("SELECT id_hash FROM sessions")
        .fetch_one(&s.pool)
        .await?;
    assert_eq!(
        hash,
        auth::digest(c.cookie.split_once('=').ok_or_else(error::internal)?.1)
    );
    Ok(())
}
#[tokio::test]
async fn login_backoff_only_counts_failures_and_never_locks_an_account() -> Result<()> {
    let s = Site::new().await?;
    let anon = Client::default();
    s.admin().await?;
    for _ in 0..11 {
        assert_eq!(
            s.send(
                &anon,
                "POST",
                "/api/auth/login",
                json!({"username":"ADMIN","password":"bad"}),
                -1
            )
            .await?
            .status,
            401
        );
    }
    assert!(s.attempts.delay("admin")?.is_zero());
    for _ in 0..11 {
        s.login("admin").await?;
    }
    assert!(s.attempts.delay("admin")?.is_zero());
    let wrong = json!({"username":" AdMin ","password":"incorrect test passphrase"});
    assert_eq!(
        s.send(&anon, "POST", "/api/auth/login", wrong, -1)
            .await?
            .status,
        401
    );
    assert_eq!(s.attempts.delay("admin")?, Duration::from_millis(100));
    for _ in 23..30 {
        assert_eq!(
            s.send(&anon, "POST", "/api/auth/login", account("admin"), -6)
                .await?
                .status,
            400
        );
    }
    let limited = s
        .send(&anon, "POST", "/api/auth/login", account("admin"), -1)
        .await?;
    assert_eq!(limited.status, 429);
    assert_eq!(limited.h["retry-after"], "900");
    assert_eq!(
        s.send(&anon, "POST", "/api/auth/login", account("ADMIN"), -8)
            .await?
            .status,
        200
    );
    assert!(s.attempts.delay("admin")?.is_zero());
    Ok(())
}
#[tokio::test]
async fn administrator_cannot_bypass_current_password_or_revoke_own_sessions() -> Result<()> {
    let s = Site::new().await?;
    let admin = s.admin().await?;
    let other = s.login("admin").await?;
    let path = format!("/api/users/{}", admin.uid);
    for body in [
        json!({"password":"unexpected new passphrase"}),
        json!({"disabled":false,"password":"unexpected new passphrase"}),
    ] {
        assert_eq!(s.send(&admin, "PUT", &path, body, -1).await?.status, 400);
    }
    let wrong = json!({"currentPassword":"incorrect current password","password":"unexpected new passphrase"});
    assert_eq!(
        s.send(&admin, "PUT", "/api/auth/password", wrong, -1)
            .await?
            .status,
        400
    );
    s.get(&admin).await?;
    s.get(&other).await?;
    s.login("admin").await?;
    Ok(())
}
#[tokio::test]
async fn isolation_and_atomic_admin_changes() -> Result<()> {
    let s = Site::new().await?;
    let a = s.admin().await?;
    let data = s.send(&a, "PUT", "/api/data", example(), 0).await?;
    assert_eq!(data.status, 200, "{}", data.v);
    assert_eq!(
        s.send(&a, "POST", "/api/users", account("member"), -1)
            .await?
            .status,
        201
    );
    assert_eq!(
        s.send(&a, "POST", "/api/users", account("MEMBER"), -1)
            .await?
            .status,
        409
    );
    let m = s.login("member").await?;
    assert_eq!(s.get(&m).await?["entries"], json!([]));
    let wrong = Client {
        uid: a.uid.clone(),
        ..m.clone()
    };
    for method in ["GET", "PUT", "DELETE"] {
        assert_eq!(
            s.send(&wrong, method, "/api/data", json!({}), 0).await?.v["code"],
            "ACCOUNT_CHANGED"
        );
    }
    assert_eq!(
        s.send(&m, "GET", "/api/users", Value::Null, -1)
            .await?
            .status,
        403
    );
    assert_eq!(
        s.send(&a, "GET", "/api/users", Value::Null, -1).await?.v["users"]
            .as_array()
            .map(Vec::len),
        Some(2)
    );
    let path = format!("/api/users/{}", m.uid);
    assert_eq!(
        s.send(&m, "DELETE", &path, Value::Null, -1).await?.status,
        403
    );
    assert_eq!(
        s.send(
            &a,
            "DELETE",
            &format!("/api/users/{}", a.uid),
            Value::Null,
            -1
        )
        .await?
        .status,
        400
    );
    assert_eq!(
        s.send(
            &a,
            "PUT",
            &path,
            json!({"disabled":true,"password":"short"}),
            -1
        )
        .await?
        .status,
        400
    );
    assert_eq!(
        s.patch(&m, json!({"upsert":{"paints":example()["paints"]}}), 0)
            .await?
            .status,
        400
    );
    assert_eq!(
        s.send(
            &m,
            "POST",
            "/api/painting-sessions",
            json!({"id":"x","title":"T","modelIds":["m"],"recipeId":"r","date":"2026-02-01"}),
            0
        )
        .await?
        .status,
        400
    );
    for flag in [true, false] {
        assert_eq!(
            s.send(&a, "PUT", &path, json!({"disabled":flag}), -1)
                .await?
                .status,
            200
        );
    }
    assert_eq!(
        s.send(&m, "GET", "/api/auth/me", Value::Null, -1)
            .await?
            .status,
        401
    );
    let fresh = s.login("member").await?;
    assert_eq!(
        s.send(&fresh, "PUT", "/api/data", example(), 0)
            .await?
            .status,
        200
    );
    assert_eq!(
        s.send(&a, "DELETE", &path, Value::Null, -1).await?.status,
        204
    );
    assert_eq!(
        s.send(&fresh, "GET", "/api/data", Value::Null, -1)
            .await?
            .status,
        401
    );
    assert_eq!(s.get(&a).await?, data.v);
    Ok(())
}
#[tokio::test]
async fn password_expiry_logout_and_recovery() -> Result<()> {
    let s = Site::new().await?;
    let a = s.admin().await?;
    let second = s.login("ADMIN").await?;
    let next = "changed test passphrase";
    assert_eq!(
        s.send(
            &a,
            "PUT",
            "/api/auth/password",
            json!({"currentPassword":PASS,"password":next}),
            -1
        )
        .await?
        .status,
        204
    );
    assert_eq!(
        s.send(&second, "GET", "/api/auth/me", Value::Null, -1)
            .await?
            .status,
        401
    );
    let mut db = s.pool.acquire().await?;
    assert!(
        recovery::reset(&mut db, "admin", "short".into())
            .await
            .is_err()
    );
    assert_eq!(
        s.send(&a, "GET", "/api/auth/me", Value::Null, -1)
            .await?
            .status,
        200
    );
    recovery::reset(&mut db, "admin", PASS.into()).await?;
    assert_eq!(
        s.send(&a, "GET", "/api/auth/me", Value::Null, -1)
            .await?
            .status,
        401
    );
    let c = s.login("admin").await?;
    assert_eq!(
        s.send(&c, "POST", "/api/auth/logout", json!({}), -1)
            .await?
            .status,
        204
    );
    assert_eq!(
        s.send(&c, "GET", "/api/auth/me", Value::Null, -1)
            .await?
            .status,
        401
    );
    let c = s.login("admin").await?;
    sqlx::query("UPDATE sessions SET expires_at=0")
        .execute(&mut *db)
        .await?;
    assert_eq!(
        s.send(&c, "GET", "/api/auth/me", Value::Null, -1)
            .await?
            .status,
        401
    );
    Ok(())
}

#[tokio::test]
async fn concurrent_writers_and_incremental_sync() -> Result<()> {
    let s = Site::new().await?;
    let c = s.admin().await?;
    let zero = s.get(&c).await?;
    assert_eq!(zero["initialized"], false);
    assert_eq!(s.patch(&c, json!({}), -1).await?.status, 428);
    for variant in [-4, -7] {
        assert_eq!(s.patch(&c, json!({}), variant).await?.status, 409);
    }
    let (one, two) = tokio::try_join!(
        s.send(&c, "PUT", "/api/data/entries/a", model("a"), 0),
        s.send(&c, "PUT", "/api/data/entries/b", model("b"), 0)
    )?;
    let mut codes = [one.status, two.status];
    codes.sort();
    assert_eq!(codes, [200, 409]);
    let current = s.get(&c).await?;
    let id = domain::field(&current["entries"][0], "id");
    assert_eq!(current["revision"], 1);
    let batch = s
        .send(
            &c,
            "POST",
            "/api/data/entries/bulk",
            json!({"records":[model("c"),model("d")]}),
            1,
        )
        .await?;
    assert_eq!(batch.h["etag"], "\"2\"");
    assert_eq!(
        batch.v["changes"]["upsert"]["entries"],
        json!([model("c"), model("d")])
    );
    assert!(batch.v.get("entries").is_none());
    assert_eq!(
        s.send(
            &c,
            "DELETE",
            &format!("/api/data/entries/{id}"),
            Value::Null,
            2
        )
        .await?
        .status,
        200
    );
    let cursor = format!(
        "/api/data?since=1&generation={}",
        domain::field(&zero, "generation")
    );
    let sync = s.send(&c, "GET", &cursor, Value::Null, -1).await?;
    assert_eq!(sync.v["changes"]["delete"]["entries"], json!([id]));
    assert_eq!(
        sync.v["changes"]["upsert"]["entries"]
            .as_array()
            .map(Vec::len),
        Some(2)
    );
    assert_eq!(
        s.send(&c, "DELETE", "/api/data", Value::Null, 1)
            .await?
            .status,
        409
    );
    let clear = s.send(&c, "DELETE", "/api/data", Value::Null, 3).await?;
    assert_eq!(clear.v["initialized"], true);
    assert_eq!(
        s.send(&c, "GET", &cursor, Value::Null, -1).await?.v,
        clear.v
    );
    assert_eq!(
        s.send(&c, "POST", "/api/data/initialize", example(), 4)
            .await?
            .status,
        400
    );
    Ok(())
}
#[tokio::test]
async fn server_catalog_links_rename_ambiguity_and_wrong_parents() -> Result<()> {
    let s = Site::new().await?;
    let c = s.admin().await?;
    let mut data = example();
    data["customCatalog"] = json!([
        item("a", "gameSystem", "Game"),
        item("b", "gameSystem", "Other")
    ]);
    let init = s.send(&c, "POST", "/api/data/initialize", data, 0).await?;
    assert_eq!(init.status, 200);
    let e = &init.v["entries"][0];
    assert_eq!(e["gameSystemId"], "a");
    assert_eq!(e["boxedSet"], "Set");
    assert_eq!(init.v["paintRecipes"][0]["factionIds"][0], e["factionId"]);
    assert_eq!(init.v["customCatalog"].as_array().map(Vec::len), Some(4));
    let rename = s
        .patch(
            &c,
            json!({"upsert":{"customCatalog":[item("a","gameSystem","Updated")]}}),
            1,
        )
        .await?;
    assert_eq!(
        rename.v["changes"]["upsert"]["entries"][0]["gameSystem"],
        "Updated"
    );
    let mut f = item(domain::field(e, "factionId"), "faction", "Guard");
    f["parentId"] = json!("b");
    let mut duplicate = item("dup", "faction", "guard");
    duplicate["parentId"] = json!("a");
    let mut bad_entry = e.clone();
    bad_entry["materialId"] = json!("a");
    let before = s.get(&c).await?;
    for changes in [
        json!({"upsert":{"customCatalog":[f]}}),
        json!({"upsert":{"customCatalog":[duplicate]}}),
        json!({"delete":{"customCatalog":["a"]}}),
        json!({"upsert":{"entries":[bad_entry]}}),
        json!({"upsert":{"customCatalog":[item("a","manufacturer","Maker 2")]}}),
    ] {
        assert_eq!(s.patch(&c, changes, 2).await?.status, 400);
        assert_eq!(s.get(&c).await?, before);
    }
    duplicate["parentId"] = json!("b");
    assert_eq!(
        s.patch(&c, json!({"upsert":{"customCatalog":[duplicate]}}), 2)
            .await?
            .status,
        200
    );
    let mut legacy = example();
    legacy["customCatalog"] = json!([
        item("a", "gameSystem", "Game"),
        item("b", "gameSystem", "GAME")
    ]);
    let imported = s.send(&c, "PUT", "/api/data", legacy, 3).await?;
    assert_eq!(imported.status, 200);
    assert!(imported.v["entries"][0].get("gameSystemId").is_none());
    assert!(imported.v["entries"][0].get("factionId").is_none());
    Ok(())
}
#[tokio::test]
async fn painting_snapshot_and_deletion_guards() -> Result<()> {
    let s = Site::new().await?;
    let c = s.admin().await?;
    let mut data = example();
    data["entries"]
        .as_array_mut()
        .ok_or_else(error::internal)?
        .push(model("second"));
    let saved = s.send(&c, "PUT", "/api/data", data, 0).await?;
    assert_eq!(saved.status, 200);
    let path = "/api/painting-sessions";
    let mut cmd = json!({"id":"session","date":"2026-01-01","title":"Model","recipeId":"r","modelIds":["m","second"]});
    for (key, value) in [
        ("durationMinutes", json!(0)),
        ("durationMinutes", json!(1441)),
        ("durationMinutes", json!(0.2)),
        ("recipeSnapshot", json!({})),
        ("title", json!(" ")),
        ("modelIds", json!(["m", "m"])),
        ("date", json!("2026-02-29")),
        ("modelIds", json!(["foreign"])),
        ("recipeId", json!("unknown")),
    ] {
        let mut invalid = cmd.clone();
        invalid[key] = value;
        assert_eq!(s.send(&c, "POST", path, invalid, 1).await?.status, 400);
    }
    assert_eq!(s.get(&c).await?, saved.v);
    let first = s.send(&c, "POST", path, cmd.clone(), 1).await?;
    assert_eq!(first.status, 200);
    assert_eq!(s.get(&c).await?["entries"], saved.v["entries"]);
    assert_eq!(s.send(&c, "POST", path, cmd.clone(), 2).await?.status, 400);
    cmd["id"] = json!("next");
    cmd["hobbyStatus"] = json!("painted");
    let result = s.send(&c, "POST", path, cmd, 2).await?;
    let changed = &result.v["changes"]["upsert"];
    for i in 0..2 {
        assert_eq!(changed["entries"][i]["paintedAt"], "2026-01-01");
    }
    let snapshot = &changed["paintingSessions"][0]["recipeSnapshot"];
    assert_eq!(snapshot["steps"][0]["paint"]["companyName"], "Company");
    assert_eq!(snapshot["steps"][0]["section"], "Body");
    let before = s.get(&c).await?;
    for key in ["entries/m", "paintCompanies/c", "paints/p"] {
        let rejected = s
            .send(&c, "DELETE", &format!("/api/data/{key}"), Value::Null, 3)
            .await?;
        assert_eq!(rejected.status, 400, "{}", rejected.v);
        assert_eq!(s.get(&c).await?, before);
    }
    let deleted = s
        .patch(
            &c,
            json!({"delete":{"paintCompanies":["c"],"paints":["p"],"paintRecipes":["r"]}}),
            3,
        )
        .await?;
    assert_eq!(deleted.status, 200, "{}", deleted.v);
    assert_eq!(
        s.get(&c).await?["paintingSessions"],
        before["paintingSessions"]
    );
    assert_eq!(
        s.patch(&c, json!({"delete":{"entries":["m"]}}), 4)
            .await?
            .status,
        400
    );
    let restored = s.send(&c, "PUT", "/api/data", before.clone(), 4).await?;
    assert_eq!(restored.status, 200);
    assert_eq!(
        s.patch(
            &c,
            json!({"delete":{"paintingSessions":["session","next"]}}),
            5
        )
        .await?
        .status,
        200
    );
    assert_eq!(s.get(&c).await?["entries"], before["entries"]);
    Ok(())
}
#[tokio::test]
async fn invalid_batches_and_sql_errors_roll_back() -> Result<()> {
    let s = Site::new().await?;
    let c = s.admin().await?;
    let before = s.get(&c).await?;
    for (key, value) in [
        ("quantity", json!(-1)),
        ("quantity", json!(1.5)),
        ("quantity", json!(1000001)),
        ("ownership", json!("unknown")),
        ("name", json!(" ")),
        ("createdAt", json!("2026-01-01")),
        ("paid", json!(-0.01)),
        ("notes", json!("x".repeat(20001))),
    ] {
        let mut bad = model("bad");
        bad[key] = value;
        assert_eq!(
            s.patch(&c, json!({"upsert":{"entries":[model("valid"),bad]}}), 0)
                .await?
                .status,
            400
        );
    }
    for url in [
        "http://localhost",
        "data:image/svg+xml;base64,/9j/2Q==",
        "data:image/jpeg;base64,aGVsbG8=",
        "data:image/jpeg;base64,AA",
        &format!(
            "data:image/jpeg;base64,/9j/{}AAAA/9k=",
            "AAAA".repeat(180000)
        ),
    ] {
        let mut invalid = example();
        invalid["paintRecipes"][0]["image"]["dataUrl"] = json!(url);
        assert_eq!(
            s.send(&c, "PUT", "/api/data", invalid, 0).await?.status,
            400
        );
    }
    assert_eq!(
        s.patch(&c, json!({"upsert":{"entries":[model("a"),model("a")]}}), 0)
            .await?
            .status,
        400
    );
    assert_eq!(
        s.send(&c, "PUT", "/api/data", json!({"entries":[]}), 0)
            .await?
            .status,
        400
    );
    let mut invalid = example();
    invalid["paintCompanies"] = json!([]);
    assert_eq!(
        s.send(&c, "PUT", "/api/data", invalid, 0).await?.status,
        400
    );
    assert_eq!(s.get(&c).await?, before);
    sqlx::query("CREATE TRIGGER fault BEFORE INSERT ON records BEGIN SELECT RAISE(ABORT,'private details'); END").execute(&s.pool).await?;
    let failure = s
        .patch(&c, json!({"upsert":{"entries":[model("a")]}}), 0)
        .await?;
    assert_eq!(failure.status, 500);
    assert!(!failure.v.to_string().contains("private"));
    sqlx::query("DROP TRIGGER fault").execute(&s.pool).await?;
    assert_eq!(s.get(&c).await?, before);
    assert_eq!(
        s.patch(&c, json!({"upsert":{"entries":[model("a")]}}), 0)
            .await?
            .status,
        200
    );
    Ok(())
}

#[tokio::test]
async fn rust_baseline_is_repeatable_and_rejects_altered_history() -> Result<()> {
    let s = Site::new().await?;
    let client = s.admin().await?;
    let before = s.get(&client).await?;
    let dir = paths(&s._dir);
    database::migrate(&dir).await?.close().await;
    assert!(!tokio::fs::try_exists(&dir.backups).await?);
    assert_eq!(s.get(&client).await?, before);
    let hash: String = sqlx::query_scalar("SELECT password_hash FROM users")
        .fetch_one(&s.pool)
        .await?;
    assert!(hash.starts_with("$argon2id$"));
    assert!(
        sqlx::query("UPDATE users SET password_hash='unsupported'")
            .execute(&s.pool)
            .await
            .is_err()
    );
    sqlx::query("UPDATE _sqlx_migrations SET checksum=x'00'")
        .execute(&s.pool)
        .await?;
    assert!(database::open(&dir).await.is_err());
    assert!(database::migrate(&dir).await.is_err());
    assert!(!tokio::fs::try_exists(&dir.backups).await?);
    Ok(())
}

#[tokio::test]
async fn restore_standalone_wal_backup_without_touching_source() -> Result<()> {
    let source = tempfile::tempdir()?;
    let original_db = paths(&source);
    database::open(&original_db).await?.close().await;
    let mut db = database::existing(&original_db.db, false).await?;
    let mode: String = sqlx::query_scalar("PRAGMA journal_mode=WAL")
        .fetch_one(&mut db)
        .await?;
    assert_eq!(mode, "wal");
    db.close().await?;
    let original = tokio::fs::read(&original_db.db).await?;
    let wal = original_db.db.with_extension("sqlite-wal");
    tokio::fs::write(&wal, b"pending").await?;
    let dir = tempfile::tempdir()?;
    let target = paths(&dir);
    assert!(backup::restore(&target, &original_db.db).await.is_err());
    tokio::fs::remove_file(&wal).await?;
    backup::restore(&target, &original_db.db).await?;
    assert_eq!(tokio::fs::read(&original_db.db).await?, original);
    assert!(!tokio::fs::try_exists(&wal).await?);
    database::migrate(&target).await?.close().await;
    Ok(())
}

#[tokio::test]
async fn online_backup_restore_drill() -> Result<()> {
    let s = Site::new().await?;
    let c = s.admin().await?;
    let expected = s.send(&c, "PUT", "/api/data", example(), 0).await?.v;
    let file = backup::create(&paths(&s._dir), false).await?;
    let t = tempfile::tempdir()?;
    let target = paths(&t);
    backup::restore(&target, &file).await?;
    assert!(backup::restore(&target, &file).await.is_err());
    let pool = database::open(&target).await?;
    let mut db = pool.acquire().await?;
    database::verify(&mut db).await?;
    assert_eq!(
        sqlx::query_scalar::<_, i64>("SELECT COUNT(*) FROM sessions")
            .fetch_one(&mut *db)
            .await?,
        0
    );
    let state = repository::version(&mut db, &c.uid).await?;
    assert_ne!(state.generation, expected["generation"]);
    for kind in domain::KINDS {
        let data: Vec<String> = sqlx::query_scalar(
            "SELECT payload FROM records WHERE user_id=? AND kind=? ORDER BY id",
        )
        .bind(&c.uid)
        .bind(kind.name())
        .fetch_all(&mut *db)
        .await?;
        let rows: Vec<Value> = data
            .iter()
            .map(|s| serde_json::from_str(s))
            .collect::<serde_json::Result<_>>()?;
        assert_eq!(rows.as_slice(), domain::list(&expected, kind.name()));
    }
    assert_eq!(s.get(&c).await?, expected);
    Ok(())
}

#[tokio::test]
async fn backup_envelopes_and_empty_catalog() -> Result<()> {
    let s = Site::new().await?;
    let c = s.admin().await?;
    let mut old = json!({"format":"quartermaster-backup","exportedAt":STAMP,"version":1,"entries":[model("id")],"customCatalog":[{"id":"x","type":"material","value":"Clay"}]});
    old["entries"][0]["receiptUrl"] = json!("removed");
    let result = s.send(&c, "PUT", "/api/data", old.clone(), 0).await?;
    assert_eq!(result.status, 200);
    assert!(result.v["entries"][0].get("receiptUrl").is_none());
    assert_eq!(result.v["customCatalog"][0]["source"], "user");
    for version in [2, 3, 99] {
        old["version"] = json!(version);
        assert_eq!(
            s.send(&c, "PUT", "/api/data", old.clone(), 1).await?.status,
            400
        );
    }
    let mut backup = example();
    backup["format"] = json!("quartermaster-backup");
    backup["exportedAt"] = json!(STAMP);
    backup["version"] = json!(3);
    assert_eq!(
        s.send(&c, "PUT", "/api/data", backup.clone(), 1)
            .await?
            .status,
        400
    );
    backup["version"] = json!(2);
    let upgraded = s.send(&c, "PUT", "/api/data", backup, 1).await?;
    assert_eq!(upgraded.status, 200);
    assert!(upgraded.v["paintRecipes"][0]["factionIds"].is_array());
    Ok(())
}

#[tokio::test]
async fn portable_v3_preserves_unlinked_labels_and_checks_references() -> Result<()> {
    let site = Site::new().await?;
    let client = site.admin().await?;
    let mut backup = example();
    backup["format"] = json!("quartermaster-backup");
    backup["version"] = json!(3);
    backup["exportedAt"] = json!(STAMP);
    backup["entries"][0]["boxedSet"] = json!("Set");
    // A unique label, two ambiguous candidates, and a label without any
    // catalog item must remain text when the export has no explicit IDs.
    backup["customCatalog"] = json!([
        item("a", "faction", "Guard"),
        item("b", "faction", "Guard"),
        item("c", "manufacturer", "Maker")
    ]);
    backup["paintRecipes"][0]["factionIds"] = json!([]);
    let result = site
        .send(&client, "PUT", "/api/data", backup.clone(), 0)
        .await?;
    assert_eq!(result.status, 200);
    for kind in domain::KINDS {
        assert_eq!(result.v[kind.name()], backup[kind.name()]);
    }
    let export = site
        .send(&client, "GET", "/api/data/export", Value::Null, -1)
        .await?;
    assert_eq!(export.status, 200);
    assert!(validation::timestamp(domain::field(
        &export.v,
        "exportedAt"
    )));
    backup["exportedAt"] = export.v["exportedAt"].clone();
    assert_eq!(export.v, backup);
    let dir = paths(&site._dir);
    let file = site._dir.path().join("portable.json");
    let mut invalid = backup.clone();
    invalid["entries"][0]["manufacturerId"] = json!("a");
    tokio::fs::write(&file, invalid.to_string()).await?;
    assert!(portable::restore(&dir, "admin", &file).await.is_err());
    assert_eq!(site.get(&client).await?, result.v);
    tokio::fs::write(&file, format!("{} trailing", backup)).await?;
    assert!(portable::restore(&dir, "admin", &file).await.is_err());
    assert_eq!(site.get(&client).await?, result.v);
    tokio::fs::write(&file, backup.to_string()).await?;
    portable::restore(&dir, "admin", &file).await?;
    assert_eq!(
        site.send(&client, "GET", "/api/auth/me", Value::Null, -1)
            .await?
            .status,
        401
    );
    let current = site.login("admin").await?;
    let saved = site.get(&current).await?;
    assert_ne!(saved["generation"], result.v["generation"]);
    assert_eq!(saved["revision"], 2);
    for kind in domain::KINDS {
        assert_eq!(saved[kind.name()], backup[kind.name()]);
    }
    Ok(())
}

#[tokio::test]
async fn photo_deltas_have_a_byte_budget_and_stream_a_consistent_snapshot() -> Result<()> {
    use base64::{Engine, engine::general_purpose::STANDARD};
    let site = Site::new().await?;
    let client = site.admin().await?;
    let saved = site
        .send(&client, "PUT", "/api/data", example(), 0)
        .await?
        .v;
    let mut bytes = vec![0; 524288];
    bytes[..3].copy_from_slice(&[255, 216, 255]);
    bytes[524286..].copy_from_slice(&[255, 217]);
    let url = format!("data:image/jpeg;base64,{}", STANDARD.encode(bytes));
    let mut recipe = saved["paintRecipes"][0].clone();
    recipe["image"]["dataUrl"] = json!(url);
    let generation = domain::field(&saved, "generation");
    let mut recipes = Vec::new();
    for id in ["p1", "p2", "p3", "p4"] {
        recipe["id"] = json!(id);
        recipes.push(recipe.clone());
    }
    assert_eq!(
        site.patch(&client, json!({"upsert":{"paintRecipes":recipes}}), 1)
            .await?
            .status,
        200
    );
    let result = site
        .send(
            &client,
            "GET",
            &format!("/api/data?generation={generation}&since=1"),
            Value::Null,
            -1,
        )
        .await?;
    assert_eq!(result.v, site.get(&client).await?);
    assert_eq!(domain::list(&result.v, "paintRecipes").len(), 5);
    let mut read = site.pool.begin().await?;
    let state = repository::version(&mut read, &client.uid).await?;
    let (sender, mut receiver) = tokio::sync::mpsc::channel(1);
    let uid = client.uid.clone();
    let producer = tokio::spawn(async move {
        repository::stream_snapshot(read, uid, repository::Snapshot::Account(state), &sender).await
    });
    let mut body = receiver.recv().await.ok_or_else(error::internal)??;
    assert!(body.len() < 800_000);
    assert_eq!(
        site.patch(&client, json!({"delete":{"paintRecipes":["p4"]}}), 2)
            .await?
            .status,
        200
    );
    while let Some(chunk) = receiver.recv().await {
        body.push_str(&chunk?);
    }
    producer.await??;
    assert_eq!(serde_json::from_str::<Value>(&body)?, result.v);
    assert_eq!(
        domain::list(&site.get(&client).await?, "paintRecipes").len(),
        4
    );
    Ok(())
}

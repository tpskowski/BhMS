use crate::{
    App,
    auth::{self, header},
    data,
    error::*,
    users,
};
use axum::{
    Json, Router,
    extract::{ConnectInfo, DefaultBodyLimit, Request, State},
    http::{HeaderValue, Method, StatusCode},
    middleware::{self, Next},
    response::{IntoResponse, Response},
    routing::{get, post, put},
};
use serde_json::{Value, json};
use std::{
    net::{IpAddr, SocketAddr},
    time::{Duration, Instant},
};
use tower::ServiceBuilder;
use tower_http::{
    services::{ServeDir, ServeFile},
    timeout::TimeoutLayer,
};

fn authorize(app: &App, req: &Request) -> Result<()> {
    let h = req.headers();
    let peer = req
        .extensions()
        .get::<ConnectInfo<SocketAddr>>()
        .ok_or_else(forbidden)?
        .0
        .ip();
    let config = &app.config;
    let host = header(h, "host").ok_or_else(forbidden)?;
    let client = if let Some(proxy) = config.proxy {
        if peer != proxy
            || header(h, "x-forwarded-proto") != Some("https")
            || config.origin != format!("https://{host}")
        {
            return Err(forbidden());
        }
        header(h, "x-forwarded-for")
            .ok_or_else(forbidden)?
            .parse::<IpAddr>()
            .map_err(|_| forbidden())?
    } else {
        let local = matches!(host.split(':').next(), Some("127.0.0.1" | "localhost"))
            || host.starts_with("[::1]");
        if !local {
            return Err(forbidden());
        }
        peer
    };
    if matches!(req.method(), &Method::GET | &Method::HEAD) {
        return Ok(());
    }
    let origin = header(h, "origin").ok_or_else(forbidden)?;
    if (config.production && origin != config.origin)
        || (!config.production && origin != format!("http://{host}"))
        || header(h, "sec-fetch-site").is_some_and(|s| s != "same-origin")
        || header(h, "x-quartermaster-data-schema").is_none()
        || !header(h, "content-type")
            .is_some_and(|s| s.split(';').next() == Some("application/json"))
    {
        return Err(forbidden());
    }
    match req.uri().path() {
        "/api/auth/login" => app.attempts.login.check(client)?,
        "/api/auth/setup" => app.attempts.setup.check(client)?,
        "/api/data" if matches!(req.method(), &Method::PUT | &Method::DELETE) => {
            app.attempts.replacement.check(client)?;
        }
        path if path == "/api/auth/password" || path.starts_with("/api/users") => {
            app.attempts.management.check(client)?;
        }
        _ => {}
    }
    Ok(())
}
async fn guard(State(app): State<App>, mut req: Request, next: Next) -> Result<Response> {
    authorize(&app, &req)?;
    let path = req.uri().path();
    if !matches!(*req.method(), Method::GET | Method::HEAD)
        && (path.starts_with("/api/data") || path == "/api/painting-sessions")
    {
        req.extensions_mut()
            .insert(data::CollectionPermit::acquire(&app.collections)?);
    }
    Ok(next.run(req).await)
}
async fn headers(State(app): State<App>, req: Request, next: Next) -> Response {
    let started = Instant::now();
    let api = req.uri().path().starts_with("/api");
    let asset = req.uri().path().starts_with("/assets/");
    let mut res = match app.requests.try_acquire() {
        Ok(_slot) => next.run(req).await,
        Err(_) => busy().into_response(),
    };
    let status = res.status();
    if api
        && !status.is_success()
        && !header(res.headers(), "content-type").is_some_and(|s| s.starts_with("application/json"))
    {
        res = Error(
            status,
            "REQUEST_ERROR",
            match status {
                StatusCode::PAYLOAD_TOO_LARGE => "Request too large.",
                StatusCode::REQUEST_TIMEOUT => "Request timed out. Reload to check for changes.",
                _ => "Invalid request.",
            },
        )
        .into_response()
    }
    let h = res.headers_mut();
    for (k, v) in [
        ("x-content-type-options", "nosniff"),
        ("referrer-policy", "same-origin"),
        ("x-frame-options", "DENY"),
        (
            "permissions-policy",
            "camera=(), microphone=(), geolocation=()",
        ),
        (
            "content-security-policy",
            "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; worker-src 'self' blob:; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'",
        ),
        (
            "cache-control",
            if api {
                "no-store"
            } else if asset && status.is_success() {
                "public, max-age=31536000, immutable"
            } else {
                "no-cache"
            },
        ),
    ] {
        h.insert(k, HeaderValue::from_static(v));
    }
    if app.config.production {
        h.insert(
            "strict-transport-security",
            HeaderValue::from_static("max-age=31536000"),
        );
    }
    if api {
        tracing::info!(
            status = status.as_u16(),
            elapsed_ms = started.elapsed().as_millis() as u64,
            "api request"
        );
    }
    res
}
async fn health() -> Json<Value> {
    Json(json!({"ok":true}))
}
async fn ready(State(app): State<App>) -> Result<Json<Value>> {
    sqlx::query("SELECT 1 FROM account_data_state LIMIT 1")
        .execute(&app.pool)
        .await
        .map_err(|_| busy())?;
    Ok(health().await)
}
pub fn router(app: App) -> Router {
    let small = Router::new()
        .route("/api/auth/status", get(auth::status))
        .route("/api/auth/setup", post(auth::setup))
        .route("/api/auth/login", post(auth::login))
        .layer(DefaultBodyLimit::max(8192));
    let protected = Router::new()
        .route("/api/auth/me", get(auth::me))
        .route("/api/auth/logout", post(auth::logout))
        .route("/api/auth/password", put(auth::change))
        .route("/api/users", get(users::list).post(users::create))
        .route("/api/users/{id}", put(users::update).delete(users::delete))
        .layer(DefaultBodyLimit::max(8192))
        .route(
            "/api/data",
            get(data::read)
                .patch(data::write)
                .put(data::write)
                .delete(data::write),
        )
        .route("/api/data/initialize", post(data::write))
        .route("/api/data/export", get(data::export))
        .route(
            "/api/data/{kind}/{id}",
            put(data::write).delete(data::write),
        )
        .route(
            "/api/data/{kind}/bulk",
            post(data::write).put(data::write).delete(data::write),
        )
        .layer(DefaultBodyLimit::max(25 * 1024 * 1024))
        .route(
            "/api/painting-sessions",
            post(data::write).layer(DefaultBodyLimit::max(1024 * 1024)),
        )
        .route_layer(middleware::from_fn_with_state(
            app.clone(),
            auth::authenticate,
        ));
    small
        .merge(protected)
        .route("/api/{*path}", axum::routing::any(|| async { missing() }))
        .layer(middleware::from_fn_with_state(app.clone(), guard))
        .route("/healthz", get(health))
        .route("/readyz", get(ready))
        .fallback_service(ServeDir::new("dist").fallback(ServeFile::new("dist/index.html")))
        .layer(
            ServiceBuilder::new()
                .layer(middleware::from_fn_with_state(app.clone(), headers))
                .layer(TimeoutLayer::with_status_code(
                    StatusCode::REQUEST_TIMEOUT,
                    Duration::from_secs(45),
                )),
        )
        .with_state(app)
}

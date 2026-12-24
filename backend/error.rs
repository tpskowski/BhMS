use axum::{
    Json,
    http::StatusCode,
    response::{IntoResponse, Response},
};
use serde_json::json;

#[derive(Debug, Clone, Copy)]
pub struct Error(pub StatusCode, pub &'static str, pub &'static str);
pub type Result<T> = std::result::Result<T, Error>;

pub fn bad(message: &'static str) -> Error {
    Error(StatusCode::BAD_REQUEST, "INVALID", message)
}
pub fn forbidden() -> Error {
    Error(StatusCode::FORBIDDEN, "FORBIDDEN", "Access denied.")
}
pub fn expired() -> Error {
    Error(
        StatusCode::UNAUTHORIZED,
        "SESSION_EXPIRED",
        "Session expired. Sign in again.",
    )
}
pub fn missing() -> Error {
    Error(StatusCode::NOT_FOUND, "MISSING", "Resource not found.")
}
pub fn internal() -> Error {
    Error(
        StatusCode::INTERNAL_SERVER_ERROR,
        "INTERNAL",
        "The server could not complete that request.",
    )
}
pub fn busy() -> Error {
    Error(
        StatusCode::SERVICE_UNAVAILABLE,
        "BUSY",
        "Server busy. Try again shortly.",
    )
}
pub fn conflict() -> Error {
    Error(
        StatusCode::CONFLICT,
        "REVISION_CONFLICT",
        "Your changes were not saved. Copy any unsaved work, then reload to see newer changes.",
    )
}
impl std::fmt::Display for Error {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(self.2)
    }
}
impl std::error::Error for Error {}
impl From<sqlx::Error> for Error {
    fn from(err: sqlx::Error) -> Self {
        if let Some(db) = err.as_database_error() {
            if db.is_foreign_key_violation() {
                return bad("A linked record is missing or still referenced in this account.");
            }
            if db.is_check_violation() {
                return bad("Record constraint or 50,000 record limit exceeded.");
            }
            if matches!(db.code().as_deref(), Some("5" | "6" | "517")) {
                return busy();
            }
        }
        if matches!(err, sqlx::Error::PoolTimedOut) {
            return busy();
        }
        tracing::error!("database operation failed");
        internal()
    }
}
impl IntoResponse for Error {
    fn into_response(self) -> Response {
        let mut response = (self.0, Json(json!({"code":self.1,"error":self.2}))).into_response();
        if self.0 == StatusCode::TOO_MANY_REQUESTS {
            response
                .headers_mut()
                .insert("retry-after", axum::http::HeaderValue::from_static("900"));
        }
        response
    }
}
pub async fn background<T: Send + 'static>(
    work: impl FnOnce() -> Result<T> + Send + 'static,
) -> Result<T> {
    tokio::task::spawn_blocking(work)
        .await
        .map_err(|_| internal())?
}

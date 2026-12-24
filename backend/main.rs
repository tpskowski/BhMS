mod auth;
mod backup;
mod catalog;
mod config;
mod data;
mod database;
mod domain;
mod error;
mod http;
mod painting;
mod password;
mod portable;
mod recovery;
mod repository;
mod throttle;
mod users;
mod validation;

use anyhow::{Result, bail, ensure};
use config::{Config, Paths};
use sqlx::SqlitePool;
use std::{net::SocketAddr, path::Path, sync::Arc, time::Duration};
use tokio::{
    io::{AsyncReadExt, AsyncWriteExt},
    net::{TcpListener, TcpStream},
    sync::Semaphore,
};

#[derive(Clone)]
struct App {
    config: Arc<Config>,
    pool: SqlitePool,
    passwords: password::Workers,
    attempts: Arc<throttle::Attempts>,
    requests: Arc<Semaphore>,
    collections: Arc<Semaphore>,
    streams: Arc<Semaphore>,
    // SQLite has a single writer. Queue locally after validation so concurrent
    // clients don't occupy pool connections sleeping inside its busy handler.
    writer: Arc<tokio::sync::Mutex<()>>,
}
impl App {
    fn new(config: Config, pool: SqlitePool) -> Self {
        Self {
            config: Arc::new(config),
            pool,
            passwords: password::Workers::new(),
            attempts: Arc::default(),
            requests: Arc::new(Semaphore::new(32)),
            collections: Arc::new(Semaphore::new(4)),
            streams: Arc::new(Semaphore::new(2)),
            writer: Arc::default(),
        }
    }
}
async fn shutdown() {
    #[cfg(unix)]
    {
        use tokio::signal::unix::{SignalKind, signal};
        if let Ok(mut term) = signal(SignalKind::terminate()) {
            tokio::select! {_=term.recv()=>{},_=tokio::signal::ctrl_c()=>{}}
            return;
        }
    }
    let _ = tokio::signal::ctrl_c().await;
}
async fn serve(paths: &Paths) -> Result<()> {
    let config = Config::load()?;
    let pool = database::open(paths).await?;
    let empty = database::empty(&mut *pool.acquire().await?).await?;
    config.validate_setup(empty)?;
    let listener = TcpListener::bind(config.bind).await?;
    let router = http::router(App::new(config, pool.clone()));
    tracing::info!("BhMS listening");
    axum::serve(
        listener,
        router.into_make_service_with_connect_info::<SocketAddr>(),
    )
    .with_graceful_shutdown(shutdown())
    .await?;
    pool.close().await;
    tracing::info!("database closed");
    Ok(())
}
async fn readiness() -> Result<()> {
    let mut stream = TcpStream::connect(("127.0.0.1", Config::load()?.bind.port())).await?;
    stream
        .write_all(b"GET /readyz HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n")
        .await?;
    let mut buf = [0; 12];
    stream.read_exact(&mut buf).await?;
    ensure!(&buf == b"HTTP/1.1 200", "not ready");
    Ok(())
}
#[tokio::main(worker_threads = 4)]
async fn main() -> Result<()> {
    tracing_subscriber::fmt()
        .json()
        .with_target(false)
        .with_max_level(tracing::Level::INFO)
        .init();
    let paths = Paths::load();
    let args: Vec<_> = std::env::args().skip(1).collect();
    match args.as_slice() {
        [] => serve(&paths).await,
        [cmd] if cmd == "--version" => {
            println!("bhms {}", env!("CARGO_PKG_VERSION"));
            Ok(())
        }
        [cmd] if cmd == "migrate" => {
            database::migrate(&paths).await?.close().await;
            Ok(())
        }
        [cmd] if cmd == "health" => {
            tokio::time::timeout(Duration::from_secs(4), readiness()).await?
        }
        [cmd] if cmd == "backup" => {
            println!("{}", backup::create(&paths, false).await?.display());
            Ok(())
        }
        [cmd, option] if cmd == "backup" && option == "--scheduled" => {
            println!("{}", backup::scheduled(&paths).await?.display());
            Ok(())
        }
        [cmd, file] if cmd == "restore" => backup::restore(&paths, Path::new(file)).await,
        [cmd, user, file, confirm] if cmd == "restore-json" && confirm == "--replace" => {
            portable::restore(&paths, user, Path::new(file)).await
        }
        [cmd, rest @ ..] if cmd == "recover" => recovery::run(&paths.db, rest).await,
        _ => bail!(
            "bhms [migrate | backup [--scheduled] | restore FILE | restore-json USERNAME FILE --replace | recover --list | recover USERNAME [--password-stdin] | health]"
        ),
    }
}

#[cfg(test)]
mod tests;

use anyhow::{Result, bail, ensure};
use std::{
    env,
    net::{IpAddr, SocketAddr},
    path::PathBuf,
};
#[derive(Clone)]
pub struct Paths {
    pub db: PathBuf,
    pub backups: PathBuf,
}
impl Paths {
    pub fn load() -> Self {
        let root = PathBuf::from(env::var_os("DATA_DIR").unwrap_or_else(|| "dev-data".into()));
        Self {
            db: root.join("quartermaster.sqlite"),
            backups: env::var_os("BACKUP_DIR").map_or_else(|| root.join("backups"), PathBuf::from),
        }
    }
}
pub struct Config {
    pub bind: SocketAddr,
    pub origin: String,
    pub production: bool,
    pub proxy: Option<IpAddr>,
    pub setup: String,
}
impl Config {
    pub fn load() -> Result<Self> {
        let production = match env::var("QM_ENV").as_deref() {
            Ok("development") => false,
            Ok("production") | Err(env::VarError::NotPresent) => true,
            _ => bail!("invalid QM_ENV"),
        };
        let host: IpAddr = env::var("HOST")
            .unwrap_or_else(|_| "127.0.0.1".into())
            .parse()?;
        let bind = SocketAddr::new(
            host,
            env::var("PORT").unwrap_or_else(|_| "3003".into()).parse()?,
        );
        let origin = env::var("PUBLIC_ORIGIN").unwrap_or_default();
        let proxy = env::var("TRUSTED_PROXY_IP")
            .ok()
            .map(|v| v.parse())
            .transpose()?;
        if production {
            let uri: axum::http::Uri = origin.parse()?;
            ensure!(
                uri.scheme_str() == Some("https")
                    && uri.authority().is_some_and(
                        |a| !a.as_str().contains('@') && origin == format!("https://{a}")
                    ),
                "PUBLIC_ORIGIN must be an exact HTTPS origin"
            );
            ensure!(proxy.is_some(), "set TRUSTED_PROXY_IP to the Caddy peer");
        } else {
            ensure!(
                host.is_loopback() && proxy.is_none(),
                "development requires loopback and no proxy"
            );
        }
        Ok(Self {
            bind,
            production,
            origin,
            proxy,
            setup: env::var("SETUP_TOKEN").unwrap_or_default(),
        })
    }
    pub fn validate_setup(&self, empty: bool) -> Result<()> {
        ensure!(
            !empty || !self.production || (32..=512).contains(&self.setup.trim().len()),
            "fresh production setup requires SETUP_TOKEN of 32 to 512 bytes"
        );
        Ok(())
    }
}

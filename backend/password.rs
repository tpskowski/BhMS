use crate::error::{Result, background, bad, busy, internal};
use argon2::{
    Algorithm, Argon2, Params, PasswordHash, PasswordHasher, PasswordVerifier, Version,
    password_hash::SaltString,
};
use std::sync::Arc;
use tokio::sync::Semaphore;

pub fn validate(password: &str) -> Result<()> {
    if !(12..=200).contains(&password.encode_utf16().count()) {
        return Err(bad("Password must be between 12 and 200 characters."));
    }
    Ok(())
}
pub fn random<const N: usize>() -> Result<[u8; N]> {
    let mut bytes = [0u8; N];
    getrandom::fill(&mut bytes).map_err(|_| internal())?;
    Ok(bytes)
}
fn engine() -> Result<Argon2<'static>> {
    Ok(Argon2::new(
        Algorithm::Argon2id,
        Version::V0x13,
        Params::new(32768, 3, 1, Some(32)).map_err(|_| internal())?,
    ))
}
fn generate(password: &str) -> Result<String> {
    let salt = SaltString::encode_b64(&random::<16>()?).map_err(|_| internal())?;
    Ok(engine()?
        .hash_password(password.as_bytes(), &salt)
        .map_err(|_| internal())?
        .to_string())
}
fn matches(password: &str, stored: &str) -> Result<bool> {
    // Do not let a corrupt PHC string request unbounded memory or iterations.
    if !stored.starts_with("$argon2id$v=19$m=32768,t=3,p=1$") || stored.len() > 128 {
        return Ok(false);
    }
    let Ok(hash) = PasswordHash::new(stored) else {
        return Ok(false);
    };
    Ok(engine()?
        .verify_password(password.as_bytes(), &hash)
        .is_ok())
}
#[derive(Clone)]
pub struct Workers(Arc<Semaphore>);
impl Workers {
    pub fn new() -> Self {
        Self(Arc::new(Semaphore::new(2)))
    }
    async fn run<T: Send + 'static>(
        &self,
        work: impl FnOnce() -> Result<T> + Send + 'static,
    ) -> Result<T> {
        let slot = self.0.clone().try_acquire_owned().map_err(|_| busy())?;
        background(move || {
            let _slot = slot;
            work()
        })
        .await
    }
    pub async fn hash(&self, password: String) -> Result<String> {
        validate(&password)?;
        self.run(move || generate(&password)).await
    }
    pub async fn verify(&self, password: String, stored: Option<String>) -> Result<bool> {
        self.run(move || match stored {
            Some(hash) => matches(&password, &hash),
            None => {
                generate(&password)?;
                Ok(false)
            }
        })
        .await
    }
}

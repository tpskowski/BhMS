use crate::error::{Error, Result, internal};
use axum::http::StatusCode;
use hashlink::LinkedHashMap;
use std::{
    hash::Hash,
    net::IpAddr,
    sync::Mutex,
    time::{Duration, Instant},
};

const WINDOW: Duration = Duration::from_secs(900);
const CAPACITY: usize = 4096;

// Fixed windows in insertion order. A new key can displace the oldest
// window only in its own bucket, never block every other caller.
struct Windows<K> {
    entries: Mutex<LinkedHashMap<K, (Instant, u32)>>,
}

impl<K: Hash + Eq> Default for Windows<K> {
    fn default() -> Self {
        Self {
            entries: Mutex::default(),
        }
    }
}

impl<K: Hash + Eq> Windows<K> {
    fn increment(&self, key: K) -> Result<u32> {
        let mut windows = self.entries.lock().map_err(|_| internal())?;
        let now = Instant::now();
        while windows
            .front()
            .is_some_and(|(_, (start, _))| now.duration_since(*start) >= WINDOW)
        {
            windows.pop_front();
        }
        if let Some((_, count)) = windows.get_mut(&key) {
            *count = count.saturating_add(1);
            return Ok(*count);
        }
        if windows.len() >= CAPACITY {
            windows.pop_front();
        }
        windows.insert(key, (now, 1));
        Ok(1)
    }
}

#[derive(Default)]
pub struct IpLimit(Windows<IpAddr>);

impl IpLimit {
    pub fn check(&self, client: IpAddr) -> Result<()> {
        if self.0.increment(client)? > 30 {
            return Err(Error(
                StatusCode::TOO_MANY_REQUESTS,
                "RATE_LIMIT",
                "Too many attempts. Try again in 15 minutes.",
            ));
        }
        Ok(())
    }
}

#[derive(Default)]
pub struct Attempts {
    pub login: IpLimit,
    pub setup: IpLimit,
    pub management: IpLimit,
    pub replacement: IpLimit,
    failures: Windows<String>,
}

impl Attempts {
    pub fn delay(&self, name: &str) -> Result<Duration> {
        let windows = self.failures.entries.lock().map_err(|_| internal())?;
        Ok(match windows.get(name) {
            Some((start, n)) if start.elapsed() < WINDOW => {
                Duration::from_millis(100 << (n - 1).min(4))
            }
            _ => Duration::ZERO,
        })
    }

    pub fn failed(&self, name: String) -> Result<()> {
        self.failures.increment(name)?;
        Ok(())
    }

    pub fn succeeded(&self, name: &str) -> Result<()> {
        self.failures
            .entries
            .lock()
            .map_err(|_| internal())?
            .remove(name);
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn capacity_and_expiry_are_local_to_each_purpose() -> anyhow::Result<()> {
        let attempts = Attempts::default();
        let ip = IpAddr::from([192, 0, 2, 1]);
        for _ in 0..30 {
            attempts.login.check(ip)?;
        }
        assert!(attempts.login.check(ip).is_err());
        for i in 0..=CAPACITY {
            attempts.failed(i.to_string())?;
            attempts
                .replacement
                .check(IpAddr::from((i as u32).to_be_bytes()))?;
        }
        assert!(attempts.login.check(ip).is_err());
        attempts.management.check(ip)?;
        attempts.setup.check(ip)?;
        assert_eq!(attempts.delay("0")?, Duration::ZERO);
        assert!(!attempts.delay("1")?.is_zero());
        for expected in [100, 200, 400, 800, 1600, 1600] {
            attempts.failed("name".into())?;
            assert_eq!(attempts.delay("name")?, Duration::from_millis(expected));
        }
        attempts.succeeded("name")?;
        assert!(attempts.delay("name")?.is_zero());
        let expired = Instant::now().checked_sub(WINDOW).ok_or_else(internal)?;
        attempts
            .login
            .0
            .entries
            .lock()
            .map_err(|_| internal())?
            .insert(ip, (expired, 30));
        attempts.login.check(ip)?;
        Ok(())
    }
}

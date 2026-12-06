use std::collections::HashMap;
use std::sync::Arc;
use std::time::{Duration, Instant};
use tokio::sync::Mutex;
use crate::error::AppError;

#[derive(Clone, Default)]
pub struct RateLimiter {
    attempts: Arc<Mutex<HashMap<(String, String), Vec<Instant>>>>,
}

impl RateLimiter {
    pub fn new() -> Self {
        Self {
            attempts: Arc::new(Mutex::new(HashMap::new())),
        }
    }

    /// Check if the request is within rate limits.
    /// If limit is exceeded, returns AppError::TooManyRequests.
    /// Otherwise, records the attempt timestamp and returns Ok(()).
    pub async fn check(
        &self,
        key: &str,
        group: &str,
        max_attempts: usize,
        window: Duration,
    ) -> Result<(), AppError> {
        const MAX_KEYS: usize = 10_000;
        let now = Instant::now();
        let cutoff = now.checked_sub(window).unwrap_or(now);

        let bounded_key: String = key.chars().take(128).collect();
        let bounded_group: String = group.chars().take(64).collect();
        let map_key = (bounded_key, bounded_group);

        let mut lock = self.attempts.lock().await;
        if !lock.contains_key(&map_key) && lock.len() >= MAX_KEYS {
            lock.retain(|_, timestamps| {
                timestamps.retain(|&t| t > cutoff);
                !timestamps.is_empty()
            });
            if lock.len() >= MAX_KEYS {
                return Err(AppError::TooManyRequests(
                    "Terlalu banyak permintaan. Harap tunggu beberapa saat sebelum mencoba lagi.".to_string(),
                ));
            }
        }

        let entry = lock.entry(map_key).or_default();
        entry.retain(|&time| time > cutoff);

        if entry.len() >= max_attempts {
            return Err(AppError::TooManyRequests(
                "Terlalu banyak percobaan login/permintaan. Harap tunggu beberapa saat sebelum mencoba lagi.".to_string(),
            ));
        }

        entry.push(now);
        Ok(())
    }

    pub async fn cleanup(&self, window: Duration) {
        let now = Instant::now();
        let cutoff = now.checked_sub(window).unwrap_or(now);
        let mut lock = self.attempts.lock().await;
        lock.retain(|_, timestamps| {
            timestamps.retain(|&t| t > cutoff);
            !timestamps.is_empty()
        });
    }
}

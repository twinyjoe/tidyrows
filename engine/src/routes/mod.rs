mod health;
mod sample;

use std::sync::Arc;

use axum::{
    Router,
    http::{HeaderMap, header::AUTHORIZATION},
    routing::get,
};
use tokio::sync::OnceCell;

use crate::{analyze::Report, auth::TokenChecker, error::EngineError};

/// What the handlers share.
struct AppState {
    tokens: TokenChecker,
    sample_report: OnceCell<Report>,
}

pub fn router(tokens: TokenChecker) -> Router {
    let state = AppState {
        tokens,
        sample_report: OnceCell::new(),
    };
    Router::new()
        .route("/health", get(health::health))
        .route("/datasets/sample/report", get(sample::report))
        .with_state(Arc::new(state))
}

/// Takes the token out of `Authorization: Bearer <token>`.
fn bearer_token(headers: &HeaderMap) -> Result<&str, EngineError> {
    headers
        .get(AUTHORIZATION)
        .and_then(|value| value.to_str().ok())
        .and_then(|value| value.strip_prefix("Bearer "))
        .ok_or(EngineError::InvalidToken)
}

#[cfg(test)]
mod tests {
    use axum::Router;

    use crate::auth::{TokenChecker, tests::PUBLIC_KEY};

    /// The real routes, with the key that `auth::tests::sign` signs for.
    pub fn router() -> Router {
        super::router(TokenChecker::new(PUBLIC_KEY).unwrap())
    }
}

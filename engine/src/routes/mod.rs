mod analysis;
mod clean;
mod delete;
mod health;
mod sample;
mod upload;

use std::sync::Arc;

use axum::{
    Router,
    http::{
        HeaderMap, Method,
        header::{AUTHORIZATION, CONTENT_TYPE},
    },
    routing::{delete, get, post, put},
};
use tokio::sync::OnceCell;
use tower_http::cors::CorsLayer;

use crate::{
    analyze::Report, auth::TokenChecker, config::Config, error::EngineError, jobs::Jobs,
    storage::Storage,
};

/// What the handlers share.
struct AppState {
    tokens: TokenChecker,
    sample_report: OnceCell<Report>,
    storage: Arc<Storage>,
    jobs: Arc<Jobs>,
}

pub fn router(config: Config) -> Router {
    let storage = config.storage;
    let state = AppState {
        tokens: config.tokens,
        sample_report: OnceCell::new(),
        jobs: Arc::new(Jobs::new(Arc::clone(&storage))),
        storage,
    };
    // Lets pages of the web app send files here and download them. The token still decides.
    let cors = CorsLayer::new()
        .allow_origin(config.web_origin)
        .allow_methods([Method::PUT, Method::GET])
        .allow_headers([AUTHORIZATION, CONTENT_TYPE]);

    Router::new()
        .route("/health", get(health::health))
        .route("/datasets/sample/report", get(sample::report))
        .route("/datasets/sample/clean", post(sample::clean))
        .route("/datasets/{dataset_id}", delete(delete::delete))
        .route("/datasets/{dataset_id}/original", put(upload::upload))
        .route(
            "/datasets/{dataset_id}/analysis",
            get(analysis::status).post(analysis::start),
        )
        .route(
            "/datasets/{dataset_id}/runs/{run_id}",
            get(clean::status).post(clean::start),
        )
        .route(
            "/datasets/{dataset_id}/runs/{run_id}/preview",
            get(clean::preview),
        )
        .route(
            "/datasets/{dataset_id}/runs/{run_id}/file",
            get(clean::download),
        )
        .layer(cors)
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
    use std::{net::Ipv4Addr, sync::Arc};

    use axum::{Router, http::HeaderValue};

    use crate::{
        auth::{TokenChecker, tests::PUBLIC_KEY},
        config::Config,
        storage::Storage,
    };

    pub const WEB_ORIGIN: &str = "https://web.example";

    /// The real routes, with the key that `auth::tests::sign` signs for.
    pub fn router() -> Router {
        super::router(Config {
            host: Ipv4Addr::LOCALHOST.into(),
            port: 0,
            tokens: TokenChecker::new(PUBLIC_KEY).unwrap(),
            web_origin: HeaderValue::from_static(WEB_ORIGIN),
            storage: Arc::new(Storage::in_memory()),
        })
    }
}

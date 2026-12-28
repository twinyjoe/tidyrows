use std::sync::Arc;

use axum::{
    extract::{Path, State},
    http::{HeaderMap, StatusCode, header::CONTENT_TYPE},
    response::IntoResponse,
};

use super::{AppState, bearer_token};
use crate::{auth::Scope, error::EngineError};

/// Starts the analysis in the background and answers at once.
pub async fn start(
    State(state): State<Arc<AppState>>,
    Path(dataset_id): Path<String>,
    headers: HeaderMap,
) -> Result<StatusCode, EngineError> {
    let token = bearer_token(&headers)?;
    state.tokens.check(token, Scope::Analyze, &dataset_id)?;
    state.jobs.start(&dataset_id).await?;
    Ok(StatusCode::ACCEPTED)
}

/// Says how far the analysis is, with the report once it is done.
pub async fn status(
    State(state): State<Arc<AppState>>,
    Path(dataset_id): Path<String>,
    headers: HeaderMap,
) -> Result<impl IntoResponse, EngineError> {
    let token = bearer_token(&headers)?;
    state.tokens.check(token, Scope::Status, &dataset_id)?;
    let json = state.jobs.status(&dataset_id).await?;
    Ok(([(CONTENT_TYPE, "application/json")], json))
}

#[cfg(test)]
mod tests {
    use axum::{
        body::{Body, to_bytes},
        http::{Method, Request, StatusCode, header::AUTHORIZATION},
    };
    use serde_json::{Value, json};
    use tower::ServiceExt;

    use crate::{
        auth::tests::{claims, sign},
        routes::tests::router,
    };

    async fn ask(method: Method, scope: &str, token_id: &str) -> (StatusCode, Value) {
        let token = sign(&claims(json!({ "scope": scope, "dataset_id": token_id })));
        let request = Request::builder()
            .method(method)
            .uri("/datasets/a/analysis")
            .header(AUTHORIZATION, format!("Bearer {token}"))
            .body(Body::empty())
            .unwrap();
        let response = router().oneshot(request).await.unwrap();
        let status = response.status();
        let body = to_bytes(response.into_body(), 1024).await.unwrap();
        (status, serde_json::from_slice(&body).unwrap_or_default())
    }

    #[tokio::test]
    async fn each_route_needs_its_own_scope_and_dataset() {
        for (method, scope, id) in [
            (Method::POST, "status", "a"),
            (Method::POST, "analyze", "b"),
            (Method::GET, "analyze", "a"),
            (Method::GET, "status", "b"),
        ] {
            let (status, _) = ask(method, scope, id).await;
            assert_eq!(status, StatusCode::FORBIDDEN, "{scope} {id}");
        }
    }

    #[tokio::test]
    async fn answers_for_a_dataset_without_a_file() {
        let (status, body) = ask(Method::POST, "analyze", "a").await;
        assert_eq!(status, StatusCode::NOT_FOUND);
        assert_eq!(body["error"]["code"], "FILE_NOT_FOUND");

        let (status, body) = ask(Method::GET, "status", "a").await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(body, json!({ "status": "none" }));
    }
}

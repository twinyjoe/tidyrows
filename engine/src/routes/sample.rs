use std::sync::Arc;

use axum::{
    Json,
    extract::State,
    http::HeaderMap,
    response::{IntoResponse, Response},
};
use tokio::task::spawn_blocking;

use super::{AppState, bearer_token};
use crate::{
    analyze::analyze,
    auth::{SAMPLE_DATASET, Scope},
    csv::read_csv,
    error::EngineError,
};

const SAMPLE_FILE: &[u8] = include_bytes!("../../sample/orders.csv");

/// The report for the built-in demo file. The file never changes, so it is
/// checked on the first request and the report stays in memory.
pub async fn report(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
) -> Result<Response, EngineError> {
    let token = bearer_token(&headers)?;
    state.tokens.check(token, Scope::Analyze, SAMPLE_DATASET)?;

    let report = state
        .sample_report
        .get_or_try_init(|| async {
            spawn_blocking(|| analyze(&read_csv(SAMPLE_FILE)?))
                .await
                .map_err(|_| EngineError::Internal)?
        })
        .await?;
    Ok(Json(report).into_response())
}

#[cfg(test)]
mod tests {
    use axum::{
        body::{Body, to_bytes},
        http::{Request, StatusCode, header::AUTHORIZATION},
    };
    use serde_json::{Value, json};
    use tower::ServiceExt;

    use crate::{
        auth::tests::{claims, sign},
        routes::tests::router,
    };

    async fn get_report(authorization: Option<String>) -> (StatusCode, Value) {
        let mut request = Request::get("/datasets/sample/report");
        if let Some(value) = authorization {
            request = request.header(AUTHORIZATION, value);
        }
        let request = request.body(Body::empty()).unwrap();
        let response = router().oneshot(request).await.unwrap();

        let status = response.status();
        let body = to_bytes(response.into_body(), 1024 * 1024).await.unwrap();
        (status, serde_json::from_slice(&body).unwrap())
    }

    fn bearer(changes: Value) -> Option<String> {
        Some(format!("Bearer {}", sign(&claims(changes))))
    }

    #[tokio::test]
    async fn returns_the_report_for_a_valid_token() {
        let (status, body) = get_report(bearer(json!({}))).await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(body["rowCount"], 200);
        assert_eq!(body["score"]["value"], 87);
    }

    #[tokio::test]
    async fn needs_a_valid_token() {
        let without_bearer = sign(&claims(json!({})));
        for authorization in [
            None,
            Some("Bearer wrong".to_string()),
            Some(without_bearer),
            bearer(json!({ "exp": 1 })),
        ] {
            let (status, body) = get_report(authorization).await;
            assert_eq!(status, StatusCode::UNAUTHORIZED);
            assert_eq!(body["error"]["code"], "INVALID_TOKEN");
        }
    }

    #[tokio::test]
    async fn needs_a_token_for_this_action_and_dataset() {
        for changes in [json!({ "scope": "clean" }), json!({ "dataset_id": "a" })] {
            let (status, body) = get_report(bearer(changes)).await;
            assert_eq!(status, StatusCode::FORBIDDEN);
            assert_eq!(body["error"]["code"], "TOKEN_NOT_ALLOWED");
        }
    }
}

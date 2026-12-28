use std::sync::Arc;

use axum::{
    body::Body,
    extract::{Path, State},
    http::{HeaderMap, StatusCode, header::CONTENT_LENGTH},
};

use super::{AppState, bearer_token};
use crate::{auth::Scope, error::EngineError};

/// Receives a file straight from the browser and stores it as the original.
pub async fn upload(
    State(state): State<Arc<AppState>>,
    Path(dataset_id): Path<String>,
    headers: HeaderMap,
    body: Body,
) -> Result<StatusCode, EngineError> {
    let token = bearer_token(&headers)?;
    let claims = state.tokens.check(token, Scope::Upload, &dataset_id)?;
    let max_bytes = claims.max_bytes.ok_or(EngineError::InvalidToken)?;

    // Refuse at once if the browser already says it is too much.
    let announced = headers
        .get(CONTENT_LENGTH)
        .and_then(|value| value.to_str().ok()?.parse::<u64>().ok());
    if announced.is_some_and(|size| size > max_bytes) {
        return Err(EngineError::FileTooLarge);
    }

    // A task of its own still cleans up when the browser disconnects.
    tokio::spawn(async move {
        let body = body.into_data_stream();
        state
            .storage
            .store_original(&dataset_id, body, max_bytes)
            .await
    })
    .await
    .map_err(|_| EngineError::Internal)??;
    Ok(StatusCode::CREATED)
}

#[cfg(test)]
mod tests {
    use axum::{
        body::{Body, to_bytes},
        http::{
            Request, StatusCode,
            header::{
                ACCESS_CONTROL_ALLOW_ORIGIN, ACCESS_CONTROL_REQUEST_HEADERS,
                ACCESS_CONTROL_REQUEST_METHOD, AUTHORIZATION, ORIGIN,
            },
        },
    };
    use serde_json::{Value, json};
    use tower::ServiceExt;

    use crate::{
        auth::tests::{sign, upload_claims},
        routes::tests::{WEB_ORIGIN, router},
    };

    const ID: &str = "3f0c2a52-7f0e-4c1b-9a53-0d1f6f0a8b11";

    async fn put(
        app: axum::Router,
        dataset_id: &str,
        changes: Value,
        body: impl Into<Body>,
    ) -> (StatusCode, Value) {
        let request = Request::put(format!("/datasets/{dataset_id}/original"))
            .header(
                AUTHORIZATION,
                format!("Bearer {}", sign(&upload_claims(changes))),
            )
            .body(body.into())
            .unwrap();
        let response = app.oneshot(request).await.unwrap();
        let status = response.status();
        let body = to_bytes(response.into_body(), 1024).await.unwrap();
        (status, serde_json::from_slice(&body).unwrap_or_default())
    }

    #[tokio::test]
    async fn accepts_one_upload_per_dataset() {
        let app = router();
        let (status, _) = put(app.clone(), ID, json!({}), "a,b\n1,2\n").await;
        assert_eq!(status, StatusCode::CREATED);

        let (status, body) = put(app, ID, json!({}), "again").await;
        assert_eq!(status, StatusCode::CONFLICT);
        assert_eq!(body["error"]["code"], "ALREADY_UPLOADED");
    }

    #[tokio::test]
    async fn accepts_a_file_as_large_as_the_token_allows() {
        // Axum refuses bodies over 2 MB in some places, so go above that.
        let size = 6 * 1024 * 1024;
        let changes = json!({ "max_bytes": size });
        let (status, _) = put(router(), ID, changes.clone(), vec![b'a'; size]).await;
        assert_eq!(status, StatusCode::CREATED);

        let (status, body) = put(router(), ID, changes, vec![b'a'; size + 1]).await;
        assert_eq!(status, StatusCode::PAYLOAD_TOO_LARGE);
        assert_eq!(body["error"]["code"], "FILE_TOO_LARGE");
    }

    #[tokio::test]
    async fn needs_an_upload_token_for_this_dataset() {
        for (changes, code) in [
            (json!({ "exp": 1 }), "INVALID_TOKEN"),
            (json!({ "max_bytes": null }), "INVALID_TOKEN"),
            (json!({ "scope": "analyze" }), "TOKEN_NOT_ALLOWED"),
            (json!({ "dataset_id": "another" }), "TOKEN_NOT_ALLOWED"),
        ] {
            let (_, body) = put(router(), ID, changes, "x").await;
            assert_eq!(body["error"]["code"], code);
        }
    }

    #[tokio::test]
    async fn the_demo_refuses_an_upload() {
        let changes = json!({ "dataset_id": "sample" });
        let (status, _) = put(router(), "sample", changes, "x").await;
        assert_eq!(status, StatusCode::FORBIDDEN);
    }

    #[tokio::test]
    async fn only_the_web_app_may_upload_from_a_browser() {
        for (origin, allowed) in [(WEB_ORIGIN, true), ("https://evil.example", false)] {
            // Browsers ask this before they send the file.
            let request = Request::options(format!("/datasets/{ID}/original"))
                .header(ORIGIN, origin)
                .header(ACCESS_CONTROL_REQUEST_METHOD, "PUT")
                .header(ACCESS_CONTROL_REQUEST_HEADERS, "authorization")
                .body(Body::empty())
                .unwrap();
            let response = router().oneshot(request).await.unwrap();
            let answer = response.headers().get(ACCESS_CONTROL_ALLOW_ORIGIN);
            assert_eq!(answer.is_some_and(|value| value == origin), allowed);
        }
    }
}

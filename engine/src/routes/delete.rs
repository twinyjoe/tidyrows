use std::sync::Arc;

use axum::{
    extract::{Path, State},
    http::{HeaderMap, StatusCode},
};

use super::{AppState, bearer_token};
use crate::{auth::Scope, error::EngineError};

/// Deletes the file and its results. Asking again changes nothing, so the web
/// app can repeat a request that got no answer.
pub async fn delete(
    State(state): State<Arc<AppState>>,
    Path(dataset_id): Path<String>,
    headers: HeaderMap,
) -> Result<StatusCode, EngineError> {
    let token = bearer_token(&headers)?;
    state.tokens.check(token, Scope::Delete, &dataset_id)?;
    state.storage.delete(&dataset_id).await?;
    Ok(StatusCode::NO_CONTENT)
}

#[cfg(test)]
mod tests {
    use axum::{
        Router,
        body::Body,
        http::{Method, Request, StatusCode, header::AUTHORIZATION},
    };
    use serde_json::{Value, json};
    use tower::ServiceExt;

    use crate::{
        auth::tests::{claims, sign, upload_claims},
        routes::tests::router,
    };

    async fn ask(app: &Router, method: Method, path: &str, claims: &Value) -> StatusCode {
        let request = Request::builder()
            .method(method)
            .uri(path)
            .header(AUTHORIZATION, format!("Bearer {}", sign(claims)))
            .body(Body::from("a,b\n1,2\n"))
            .unwrap();
        app.clone().oneshot(request).await.unwrap().status()
    }

    fn upload(app: &Router) -> impl Future<Output = StatusCode> {
        let claims = upload_claims(json!({ "dataset_id": "a" }));
        async move { ask(app, Method::PUT, "/datasets/a/original", &claims).await }
    }

    #[tokio::test]
    async fn deletes_a_file_for_good() {
        let app = router();
        assert_eq!(upload(&app).await, StatusCode::CREATED);

        let token = claims(json!({ "scope": "delete", "dataset_id": "a" }));
        for _ in 0..2 {
            let status = ask(&app, Method::DELETE, "/datasets/a", &token).await;
            assert_eq!(status, StatusCode::NO_CONTENT);
        }
        // The browser may still hold a valid upload token.
        assert_eq!(upload(&app).await, StatusCode::NOT_FOUND);
    }

    #[tokio::test]
    async fn needs_a_delete_token_for_this_dataset() {
        let app = router();
        assert_eq!(upload(&app).await, StatusCode::CREATED);

        for (scope, id) in [("analyze", "a"), ("upload", "a"), ("delete", "b")] {
            let token = claims(json!({ "scope": scope, "dataset_id": id }));
            let status = ask(&app, Method::DELETE, "/datasets/a", &token).await;
            assert_eq!(status, StatusCode::FORBIDDEN, "{scope} {id}");
        }
        let expired = claims(json!({ "scope": "delete", "dataset_id": "a", "exp": 1 }));
        let status = ask(&app, Method::DELETE, "/datasets/a", &expired).await;
        assert_eq!(status, StatusCode::UNAUTHORIZED);

        let request = Request::delete("/datasets/a").body(Body::empty()).unwrap();
        let status = app.clone().oneshot(request).await.unwrap().status();
        assert_eq!(status, StatusCode::UNAUTHORIZED);

        // The file is still there, so it cannot be uploaded again.
        assert_eq!(upload(&app).await, StatusCode::CONFLICT);
    }

    #[tokio::test]
    async fn nobody_can_delete_the_sample() {
        let token = claims(json!({ "scope": "delete", "dataset_id": "sample" }));
        let status = ask(&router(), Method::DELETE, "/datasets/sample", &token).await;
        assert_eq!(status, StatusCode::FORBIDDEN);
    }
}

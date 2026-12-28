use axum::Json;
use serde::Serialize;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Health {
    status: &'static str,
}

/// The only route that needs no token, so it must never return private data.
pub async fn health() -> Json<Health> {
    Json(Health { status: "ok" })
}

#[cfg(test)]
mod tests {
    use axum::{
        body::{Body, to_bytes},
        http::{Request, StatusCode},
    };
    use serde_json::Value;
    use tower::ServiceExt;

    use crate::routes::tests::router;

    #[tokio::test]
    async fn health_matches_the_contract() {
        let request = Request::get("/health").body(Body::empty()).unwrap();
        let response = router().oneshot(request).await.unwrap();
        assert_eq!(response.status(), StatusCode::OK);

        let body = to_bytes(response.into_body(), 1024).await.unwrap();
        let actual: Value = serde_json::from_slice(&body).unwrap();
        let expected: Value =
            serde_json::from_str(include_str!("../../../contracts/health.json")).unwrap();
        assert_eq!(actual, expected);
    }
}

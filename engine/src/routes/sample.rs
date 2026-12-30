use std::sync::Arc;

use axum::{
    Json,
    body::Bytes,
    extract::State,
    http::HeaderMap,
    response::{IntoResponse, Response},
};
use serde::Serialize;
use tokio::task::spawn_blocking;

use super::{AppState, bearer_token};
use crate::{
    analyze::analyze,
    auth::{SAMPLE_DATASET, Scope},
    clean::{self, Changes, Options, Preview},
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

/// A clean file with its preview, all in one answer.
#[derive(Serialize)]
struct CleanSample {
    changes: Changes,
    preview: Preview,
    file: String,
}

/// Cleans the demo file with the chosen fixes. It is small, so there is no job
/// and nothing is stored: visitors can neither see nor replace each other's
/// results.
pub async fn clean(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    body: Bytes,
) -> Result<Response, EngineError> {
    let token = bearer_token(&headers)?;
    state.tokens.check(token, Scope::Clean, SAMPLE_DATASET)?;
    let options: Options =
        serde_json::from_slice(&body).map_err(|_| EngineError::InvalidOptions)?;

    let result = spawn_blocking(move || clean_file(SAMPLE_FILE, &options))
        .await
        .map_err(|_| EngineError::Internal)??;
    Ok(Json(result).into_response())
}

fn clean_file(file: &[u8], options: &Options) -> Result<CleanSample, EngineError> {
    let table = read_csv(file)?;
    let cleaned = clean::clean(&table, options)?;
    let mut file = Vec::new();
    let preview = cleaned.write(&mut file)?;
    Ok(CleanSample {
        changes: cleaned.changes,
        preview,
        file: String::from_utf8(file).map_err(|_| EngineError::Internal)?,
    })
}

#[cfg(test)]
mod tests {
    use axum::{
        body::{Body, to_bytes},
        http::{Request, StatusCode, header::AUTHORIZATION},
    };
    use serde_json::{Value, json};
    use tower::ServiceExt;

    use super::{SAMPLE_FILE, clean_file};
    use crate::{
        auth::tests::{claims, sign},
        clean::Options,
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

    const OPTIONS: &str = include_str!("../../../contracts/clean-options.json");
    const PLAIN: &str = r#"{"spaces":true,"duplicates":true,"markers":[],"columns":{}}"#;

    async fn clean(changes: Value, body: &str) -> (StatusCode, Value) {
        let request = Request::post("/datasets/sample/clean")
            .header(AUTHORIZATION, bearer(changes).unwrap())
            .body(Body::from(body.to_owned()))
            .unwrap();
        let response = router().oneshot(request).await.unwrap();
        let status = response.status();
        let body = to_bytes(response.into_body(), 1024 * 1024).await.unwrap();
        (status, serde_json::from_slice(&body).unwrap())
    }

    #[test]
    fn cleans_a_file_into_the_agreed_shape() {
        let expected: Value =
            serde_json::from_str(include_str!("../../../contracts/clean-sample.json")).unwrap();
        let result = clean_file(b"a,b\n x,1\nx,1\ny,2\n", &Options::default()).unwrap();
        assert_eq!(serde_json::to_value(result).unwrap(), expected);
    }

    #[tokio::test]
    async fn a_visitor_gets_the_clean_sample_with_its_preview() {
        let (status, body) = clean(json!({ "scope": "clean" }), PLAIN).await;
        assert_eq!(status, StatusCode::OK);
        let file = body["file"].as_str().unwrap();
        assert_ne!(file.as_bytes(), SAMPLE_FILE);
        let rows = file.lines().count() - 1;
        assert_eq!(body["changes"]["rowCount"], rows);
        assert_eq!(body["preview"]["rows"].as_array().unwrap().len(), 100);

        // The sample itself is as it was.
        let (_, report) = get_report(bearer(json!({}))).await;
        assert_eq!(report["rowCount"], 200);
    }

    #[tokio::test]
    async fn cleaning_the_sample_takes_only_options_and_never_a_file() {
        for body in ["", "a,b\n1,2\n", "{}"] {
            let (status, body) = clean(json!({ "scope": "clean" }), body).await;
            assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY);
            assert_eq!(body["error"]["code"], "INVALID_OPTIONS");
        }
    }

    #[tokio::test]
    async fn cleaning_the_sample_needs_its_own_token() {
        for changes in [
            json!({ "scope": "analyze" }),
            json!({ "scope": "clean", "dataset_id": "a" }),
        ] {
            let (status, _) = clean(changes, OPTIONS).await;
            assert_eq!(status, StatusCode::FORBIDDEN);
        }
        let (status, _) = clean(json!({ "scope": "clean", "exp": 1 }), OPTIONS).await;
        assert_eq!(status, StatusCode::UNAUTHORIZED);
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

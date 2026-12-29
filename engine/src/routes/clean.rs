use std::sync::Arc;

use axum::{
    body::{Body, Bytes},
    extract::{Path, State},
    http::{
        HeaderMap, StatusCode,
        header::{CONTENT_DISPOSITION, CONTENT_LENGTH, CONTENT_TYPE, X_CONTENT_TYPE_OPTIONS},
    },
    response::IntoResponse,
};

use super::{AppState, bearer_token};
use crate::{auth::Scope, clean::Options, error::EngineError};

type RunPath = Path<(String, String)>;

/// Starts cleaning in the background and answers at once.
pub async fn start(
    State(state): State<Arc<AppState>>,
    Path((dataset_id, run_id)): RunPath,
    headers: HeaderMap,
    body: Bytes,
) -> Result<StatusCode, EngineError> {
    let token = bearer_token(&headers)?;
    let tokens = &state.tokens;
    tokens.check_run(token, Scope::Clean, &dataset_id, &run_id)?;
    let options: Options =
        serde_json::from_slice(&body).map_err(|_| EngineError::InvalidOptions)?;
    state
        .jobs
        .start_cleaning(&dataset_id, &run_id, options)
        .await?;
    Ok(StatusCode::ACCEPTED)
}

/// Says how far the cleaning is, with what changed once it is done.
pub async fn status(
    State(state): State<Arc<AppState>>,
    Path((dataset_id, run_id)): RunPath,
    headers: HeaderMap,
) -> Result<impl IntoResponse, EngineError> {
    let token = bearer_token(&headers)?;
    let tokens = &state.tokens;
    tokens.check_run(token, Scope::Status, &dataset_id, &run_id)?;
    let json = state.jobs.cleaning_status(&dataset_id, &run_id).await?;
    Ok(([(CONTENT_TYPE, "application/json")], json))
}

/// The first rows of the clean file, with the old values of changed cells.
pub async fn preview(
    State(state): State<Arc<AppState>>,
    Path((dataset_id, run_id)): RunPath,
    headers: HeaderMap,
) -> Result<impl IntoResponse, EngineError> {
    let token = bearer_token(&headers)?;
    let tokens = &state.tokens;
    tokens.check_run(token, Scope::Preview, &dataset_id, &run_id)?;
    let json = state.storage.read_preview(&dataset_id, &run_id).await?;
    Ok(([(CONTENT_TYPE, "application/json")], json))
}

/// Sends the clean file straight to the browser.
pub async fn download(
    State(state): State<Arc<AppState>>,
    Path((dataset_id, run_id)): RunPath,
    headers: HeaderMap,
) -> Result<impl IntoResponse, EngineError> {
    let token = bearer_token(&headers)?;
    let tokens = &state.tokens;
    tokens.check_run(token, Scope::Download, &dataset_id, &run_id)?;
    let (size, file) = state.storage.open_clean(&dataset_id, &run_id).await?;
    let headers = [
        (CONTENT_TYPE, "text/csv; charset=utf-8".to_owned()),
        (CONTENT_LENGTH, size.to_string()),
        // The web app knows the user's file name and sets it.
        (CONTENT_DISPOSITION, "attachment".to_owned()),
        (X_CONTENT_TYPE_OPTIONS, "nosniff".to_owned()),
    ];
    Ok((headers, Body::from_stream(file)))
}

#[cfg(test)]
mod tests {
    use std::time::Duration;

    use axum::{
        Router,
        body::to_bytes,
        http::{
            Method, Request,
            header::{ACCESS_CONTROL_ALLOW_ORIGIN, AUTHORIZATION, ORIGIN},
        },
        response::Response,
    };
    use serde_json::{Value, json};
    use tower::ServiceExt;

    use super::*;
    use crate::{
        auth::tests::{claims, run_claims, sign, upload_claims},
        routes::tests::{WEB_ORIGIN, router},
    };

    const FILE: &str = include_str!("../../../fixtures/small-orders.csv");
    const OPTIONS: &str = include_str!("../../../contracts/clean-options.json");

    async fn ask(app: &Router, method: Method, path: &str, claims: &Value, body: &str) -> Response {
        let request = Request::builder()
            .method(method)
            .uri(format!("/datasets/{path}"))
            .header(AUTHORIZATION, format!("Bearer {}", sign(claims)))
            .header(ORIGIN, WEB_ORIGIN)
            .body(Body::from(body.to_owned()))
            .unwrap();
        app.clone().oneshot(request).await.unwrap()
    }

    fn token(scope: &str, dataset: &str, run: &str) -> Value {
        run_claims(json!({ "scope": scope, "dataset_id": dataset, "run_id": run }))
    }

    async fn text(response: Response) -> String {
        let body = to_bytes(response.into_body(), 1024 * 1024).await.unwrap();
        String::from_utf8(body.to_vec()).unwrap()
    }

    async fn upload(app: &Router, id: &str) {
        let claims = upload_claims(json!({ "dataset_id": id }));
        let response = ask(app, Method::PUT, &format!("{id}/original"), &claims, FILE).await;
        assert_eq!(response.status(), StatusCode::CREATED);
    }

    /// An app where dataset `a` has the finished run `r`.
    async fn app_with_clean_file() -> Router {
        let app = router();
        upload(&app, "a").await;
        let clean = token("clean", "a", "r");
        let response = ask(&app, Method::POST, "a/runs/r", &clean, OPTIONS).await;
        assert_eq!(response.status(), StatusCode::ACCEPTED);
        for _ in 0..1000 {
            let status = token("status", "a", "r");
            let answer = ask(&app, Method::GET, "a/runs/r", &status, "").await;
            if text(answer).await.starts_with(r#"{"status":"done""#) {
                return app;
            }
            tokio::time::sleep(Duration::from_millis(10)).await;
        }
        panic!("the run did not finish");
    }

    #[tokio::test]
    async fn the_download_starts_with_the_rows_of_the_preview() {
        let app = app_with_clean_file().await;
        let preview = token("preview", "a", "r");
        let preview = ask(&app, Method::GET, "a/runs/r/preview", &preview, "").await;
        let preview: Value = serde_json::from_str(&text(preview).await).unwrap();
        // Dates in row 4 and 5 had other formats.
        assert_eq!(preview["rows"][2]["before"]["1"], "03/04/2026");
        assert_eq!(preview["rows"][2]["cells"][1], "2026-04-03");

        let download = token("download", "a", "r");
        let file = ask(&app, Method::GET, "a/runs/r/file", &download, "").await;
        assert_eq!(file.headers()[CONTENT_TYPE], "text/csv; charset=utf-8");
        assert_eq!(file.headers()[CONTENT_DISPOSITION], "attachment");
        // The browser gets it from a page of the web app.
        assert_eq!(file.headers()[ACCESS_CONTROL_ALLOW_ORIGIN], WEB_ORIGIN);
        let file = text(file).await;

        let line = |cells: &Value| {
            let cells = cells.as_array().unwrap().iter();
            cells
                .map(|c| c.as_str().unwrap())
                .collect::<Vec<_>>()
                .join(",")
        };
        let mut expected = vec![line(&preview["columns"])];
        expected.extend(
            preview["rows"]
                .as_array()
                .unwrap()
                .iter()
                .map(|r| line(&r["cells"])),
        );
        assert_eq!(file.lines().collect::<Vec<_>>(), expected);
    }

    #[tokio::test]
    async fn each_route_needs_its_own_scope_dataset_and_run() {
        let app = app_with_clean_file().await;
        upload(&app, "b").await;
        for (method, path, scope) in [
            (Method::POST, "a/runs/r", "clean"),
            (Method::GET, "a/runs/r", "status"),
            (Method::GET, "a/runs/r/preview", "preview"),
            (Method::GET, "a/runs/r/file", "download"),
        ] {
            let mut wrong = vec![
                token(scope, "b", "r"),
                token(scope, "a", "other"),
                claims(json!({ "scope": scope, "dataset_id": "a" })), // no run
            ];
            let scopes = [
                "upload", "analyze", "clean", "status", "preview", "download",
            ];
            let others = scopes.into_iter().filter(|other| *other != scope);
            wrong.extend(others.map(|other| token(other, "a", "r")));
            for claims in wrong {
                let response = ask(&app, method.clone(), path, &claims, OPTIONS).await;
                assert_eq!(response.status(), StatusCode::FORBIDDEN, "{path} {claims}");
            }

            let mut expired = token(scope, "a", "r");
            expired["exp"] = 1.into();
            let response = ask(&app, method.clone(), path, &expired, OPTIONS).await;
            assert_eq!(response.status(), StatusCode::UNAUTHORIZED, "{path}");

            let request = Request::builder()
                .method(method)
                .uri(format!("/datasets/{path}"))
                .body(Body::empty())
                .unwrap();
            let response = app.clone().oneshot(request).await.unwrap();
            assert_eq!(response.status(), StatusCode::UNAUTHORIZED, "{path}");
        }
    }

    #[tokio::test]
    async fn refuses_options_it_does_not_know() {
        let app = router();
        upload(&app, "a").await;
        let clean = token("clean", "a", "r");
        for options in [
            "",
            "{}",
            &OPTIONS.replace("spaces", "space"),
            &OPTIONS.replace("dayFirst", "guess"),
            &OPTIONS.replace("\"names\"", "\"name\""),
            &OPTIONS.replace("\"1\"", "\"first\""),
        ] {
            let response = ask(&app, Method::POST, "a/runs/r", &clean, options).await;
            assert_eq!(response.status(), StatusCode::UNPROCESSABLE_ENTITY);
            assert!(text(response).await.contains("INVALID_OPTIONS"));
        }
    }

    #[tokio::test]
    async fn answers_for_what_does_not_exist() {
        let app = router();
        for (method, path, scope) in [
            (Method::POST, "a/runs/r", "clean"),
            (Method::GET, "a/runs/r/preview", "preview"),
            (Method::GET, "a/runs/r/file", "download"),
        ] {
            let claims = token(scope, "a", "r");
            let response = ask(&app, method, path, &claims, OPTIONS).await;
            assert_eq!(response.status(), StatusCode::NOT_FOUND, "{path}");
        }
    }

    #[tokio::test]
    async fn deleting_the_file_also_deletes_its_clean_file() {
        let app = app_with_clean_file().await;
        let delete = claims(json!({ "scope": "delete", "dataset_id": "a" }));
        let response = ask(&app, Method::DELETE, "a", &delete, "").await;
        assert_eq!(response.status(), StatusCode::NO_CONTENT);

        // A download token that the browser still holds is of no use.
        let download = token("download", "a", "r");
        let response = ask(&app, Method::GET, "a/runs/r/file", &download, "").await;
        assert_eq!(response.status(), StatusCode::NOT_FOUND);
    }
}

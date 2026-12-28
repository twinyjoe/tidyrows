use axum::{
    Json,
    http::StatusCode,
    response::{IntoResponse, Response},
};
use polars::error::PolarsError;
use serde::Serialize;
use serde_json::json;
use thiserror::Error;

/// Everything that can go wrong with a request or a user's file.
///
/// Messages never include the cause from Polars, because it can quote cells.
#[derive(Debug, Error)]
pub enum EngineError {
    #[error("the file is empty")]
    EmptyFile,
    #[error("the file cannot be read as CSV")]
    UnreadableCsv(#[from] PolarsError),
    #[error("the token is missing, wrong or expired")]
    InvalidToken,
    #[error("the token does not allow this action")]
    TokenNotAllowed,
    #[error("the file is larger than allowed")]
    FileTooLarge,
    #[error("this dataset already has a file")]
    AlreadyUploaded,
    #[error("this dataset has no file yet")]
    FileNotFound,
    #[error("the upload stopped before the end")]
    UploadInterrupted,
    #[error("the storage failed")]
    Storage(#[from] object_store::Error),
    #[error("the engine failed")]
    Internal,
}

impl EngineError {
    /// The web app chooses its wording from the code, so codes must not change.
    fn status_and_code(&self) -> (StatusCode, &'static str) {
        match self {
            Self::EmptyFile => (StatusCode::UNPROCESSABLE_ENTITY, "EMPTY_FILE"),
            Self::UnreadableCsv(_) => (StatusCode::UNPROCESSABLE_ENTITY, "UNREADABLE_CSV"),
            Self::InvalidToken => (StatusCode::UNAUTHORIZED, "INVALID_TOKEN"),
            Self::TokenNotAllowed => (StatusCode::FORBIDDEN, "TOKEN_NOT_ALLOWED"),
            Self::FileTooLarge => (StatusCode::PAYLOAD_TOO_LARGE, "FILE_TOO_LARGE"),
            Self::AlreadyUploaded => (StatusCode::CONFLICT, "ALREADY_UPLOADED"),
            Self::FileNotFound => (StatusCode::NOT_FOUND, "FILE_NOT_FOUND"),
            Self::UploadInterrupted => (StatusCode::BAD_REQUEST, "UPLOAD_INTERRUPTED"),
            Self::Storage(_) => (StatusCode::INTERNAL_SERVER_ERROR, "STORAGE"),
            Self::Internal => (StatusCode::INTERNAL_SERVER_ERROR, "INTERNAL"),
        }
    }
}

/// What the web app sees of an error, as in `contracts/error.json`.
#[derive(Serialize)]
pub struct ErrorBody {
    code: &'static str,
    message: String,
}

impl EngineError {
    pub fn body(&self) -> ErrorBody {
        ErrorBody {
            code: self.status_and_code().1,
            message: self.to_string(),
        }
    }

    /// Writes our own failures to the log. A bad file or token is not one.
    pub fn log(&self) {
        match self {
            // This cause holds keys and system errors, but no file contents.
            Self::Storage(cause) => tracing::error!("{self}: {cause}"),
            _ if self.status_and_code().0.is_server_error() => tracing::error!("{self}"),
            _ => {}
        }
    }
}

impl IntoResponse for EngineError {
    fn into_response(self) -> Response {
        self.log();
        let body = Json(json!({ "error": self.body() }));
        (self.status_and_code().0, body).into_response()
    }
}

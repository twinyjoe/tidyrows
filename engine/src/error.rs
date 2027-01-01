use axum::{
    Json,
    http::StatusCode,
    response::{IntoResponse, Response},
};
use polars::error::PolarsError;
use serde::Serialize;
use serde_json::{Value, json};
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
    #[error("the file is not text in a known encoding")]
    UnreadableText,
    #[error("the first row has no column names")]
    NoHeader,
    #[error("The file has {found} columns, the limit is {limit}.")]
    TooManyColumns { found: usize, limit: usize },
    #[error("The file has {found} rows, the limit is {limit}.")]
    TooManyRows { found: usize, limit: usize },
    #[error("The file has {found} cells, the limit is {limit}.")]
    TooManyCells { found: usize, limit: usize },
    #[error("Row {row} has {found} values, expected {expected}.")]
    RowLengthMismatch {
        row: usize,
        found: usize,
        expected: usize,
    },
    #[error("Row {row} has a quotation mark in the wrong place.")]
    BadQuotes { row: usize },
    #[error("a chosen fix does not fit this file")]
    InvalidOptions,
    #[error("Column {column} has more than one currency.")]
    MixedCurrencies { column: usize },
    #[error("filling the missing values would make the file too large")]
    CleanFileTooLarge,
    #[error("the token is missing, wrong or expired")]
    InvalidToken,
    #[error("the token does not allow this action")]
    TokenNotAllowed,
    #[error("the file is larger than allowed")]
    FileTooLarge,
    #[error("this dataset already has a file")]
    AlreadyUploaded,
    #[error("this dataset has no file, or it was deleted")]
    FileNotFound,
    #[error("the upload stopped before the end")]
    UploadInterrupted,
    /// Only when nobody takes the output any more, so the reason lies there.
    #[error("the clean file could not be written")]
    Write(#[from] std::io::Error),
    #[error("the storage failed")]
    Storage(#[from] object_store::Error),
    #[error("the engine failed")]
    Internal,
}

impl EngineError {
    /// The web app chooses its wording from the code, so codes must not change.
    fn status_and_code(&self) -> (StatusCode, &'static str) {
        const BAD_FILE: StatusCode = StatusCode::UNPROCESSABLE_ENTITY;
        match self {
            Self::EmptyFile => (BAD_FILE, "EMPTY_FILE"),
            Self::UnreadableCsv(_) => (BAD_FILE, "UNREADABLE_CSV"),
            Self::UnreadableText => (BAD_FILE, "UNREADABLE_TEXT"),
            Self::NoHeader => (BAD_FILE, "NO_HEADER"),
            Self::TooManyColumns { .. } => (BAD_FILE, "TOO_MANY_COLUMNS"),
            Self::TooManyRows { .. } => (BAD_FILE, "TOO_MANY_ROWS"),
            Self::TooManyCells { .. } => (BAD_FILE, "TOO_MANY_CELLS"),
            Self::RowLengthMismatch { .. } => (BAD_FILE, "ROW_LENGTH_MISMATCH"),
            Self::BadQuotes { .. } => (BAD_FILE, "BAD_QUOTES"),
            Self::InvalidOptions => (BAD_FILE, "INVALID_OPTIONS"),
            Self::MixedCurrencies { .. } => (BAD_FILE, "MIXED_CURRENCIES"),
            Self::CleanFileTooLarge => (BAD_FILE, "CLEAN_FILE_TOO_LARGE"),
            Self::InvalidToken => (StatusCode::UNAUTHORIZED, "INVALID_TOKEN"),
            Self::TokenNotAllowed => (StatusCode::FORBIDDEN, "TOKEN_NOT_ALLOWED"),
            Self::FileTooLarge => (StatusCode::PAYLOAD_TOO_LARGE, "FILE_TOO_LARGE"),
            Self::AlreadyUploaded => (StatusCode::CONFLICT, "ALREADY_UPLOADED"),
            Self::FileNotFound => (StatusCode::NOT_FOUND, "FILE_NOT_FOUND"),
            Self::UploadInterrupted => (StatusCode::BAD_REQUEST, "UPLOAD_INTERRUPTED"),
            Self::Storage(_) | Self::Write(_) => (StatusCode::INTERNAL_SERVER_ERROR, "STORAGE"),
            Self::Internal => (StatusCode::INTERNAL_SERVER_ERROR, "INTERNAL"),
        }
    }

    /// Numbers that help the user find the problem. Never cell values.
    fn details(&self) -> Option<Value> {
        match self {
            Self::TooManyColumns { found, limit }
            | Self::TooManyRows { found, limit }
            | Self::TooManyCells { found, limit } => {
                Some(json!({ "found": found, "limit": limit }))
            }
            Self::RowLengthMismatch {
                row,
                found,
                expected,
            } => Some(json!({ "row": row, "found": found, "expected": expected })),
            Self::BadQuotes { row } => Some(json!({ "row": row })),
            Self::MixedCurrencies { column } => Some(json!({ "column": column })),
            _ => None,
        }
    }
}

/// What the web app sees of an error, as in `contracts/error.json`.
#[derive(Serialize)]
pub struct ErrorBody {
    code: &'static str,
    message: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    details: Option<Value>,
}

impl EngineError {
    pub fn body(&self) -> ErrorBody {
        ErrorBody {
            code: self.status_and_code().1,
            message: self.to_string(),
            details: self.details(),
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn matches_the_contract() {
        let expected: Value =
            serde_json::from_str(include_str!("../../contracts/error.json")).unwrap();
        let error = EngineError::RowLengthMismatch {
            row: 214,
            found: 9,
            expected: 8,
        };
        assert_eq!(json!({ "error": error.body() }), expected);
        assert_eq!(json!(EngineError::Internal.body()).get("details"), None);
    }
}

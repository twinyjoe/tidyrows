use polars::error::PolarsError;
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
}

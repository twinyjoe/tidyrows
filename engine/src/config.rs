use std::{
    env::{self, VarError},
    path::Path,
};

use axum::http::HeaderValue;

use crate::{auth::TokenChecker, storage::Storage};

const DEFAULT_PORT: u16 = 8080;
const DEFAULT_WEB_ORIGIN: &str = "http://localhost:3000";
/// Below `engine/`, where Git ignores it.
const DEFAULT_STORAGE_FOLDER: &str = "data";

pub struct Config {
    pub port: u16,
    pub tokens: TokenChecker,
    pub web_origin: HeaderValue,
    pub storage: Storage,
}

impl Config {
    pub fn from_env() -> Result<Self, String> {
        let port = match env::var("PORT") {
            Ok(value) => parse_port(&value)?,
            Err(VarError::NotPresent) => DEFAULT_PORT,
            Err(VarError::NotUnicode(_)) => return Err("PORT is not valid text".to_string()),
        };

        let public_key = env::var("ENGINE_TOKEN_PUBLIC_KEY")
            .map_err(|_| "ENGINE_TOKEN_PUBLIC_KEY is missing, see engine/.env.example")?;
        let tokens = TokenChecker::new(&public_key)
            .ok_or("ENGINE_TOKEN_PUBLIC_KEY is not an Ed25519 public key")?;

        let web_origin = env::var("WEB_ORIGIN").unwrap_or(DEFAULT_WEB_ORIGIN.to_string());
        let folder = env::var("STORAGE_LOCAL_PATH").unwrap_or(DEFAULT_STORAGE_FOLDER.to_string());

        Ok(Self {
            port,
            tokens,
            web_origin: parse_origin(&web_origin)?,
            storage: Storage::local(Path::new(&folder))?,
        })
    }
}

/// Browsers compare the origin letter by letter, so a path or a slash at the end
/// would block every upload.
fn parse_origin(value: &str) -> Result<HeaderValue, String> {
    let host = value
        .strip_prefix("https://")
        .or_else(|| value.strip_prefix("http://"));
    match (host, HeaderValue::from_str(value)) {
        (Some(host), Ok(origin)) if !host.is_empty() && !host.contains('/') => Ok(origin),
        _ => Err(format!(
            "WEB_ORIGIN must look like https://example.com, got \"{value}\""
        )),
    }
}

fn parse_port(value: &str) -> Result<u16, String> {
    match value.parse() {
        Ok(port) if port > 0 => Ok(port),
        _ => Err(format!(
            "PORT must be a number from 1 to 65535, got \"{value}\""
        )),
    }
}

#[cfg(test)]
mod tests {
    use super::{parse_origin, parse_port};

    #[test]
    fn accepts_a_valid_port() {
        assert_eq!(parse_port("9000"), Ok(9000));
    }

    #[test]
    fn needs_an_origin_without_a_path() {
        assert!(parse_origin("http://localhost:3000").is_ok());
        for value in ["", "example.com", "https://", "https://a.com/", "*"] {
            assert!(parse_origin(value).is_err(), "{value}");
        }
    }

    #[test]
    fn rejects_values_that_are_not_ports() {
        for value in ["", "0", "65536", "-1", "abc"] {
            let error = parse_port(value).unwrap_err();
            assert!(error.contains("PORT must be a number"), "{value}: {error}");
        }
    }
}

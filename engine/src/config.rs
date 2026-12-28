use std::env::{self, VarError};

use crate::auth::TokenChecker;

const DEFAULT_PORT: u16 = 8080;

pub struct Config {
    pub port: u16,
    pub tokens: TokenChecker,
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

        Ok(Self { port, tokens })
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
    use super::parse_port;

    #[test]
    fn accepts_a_valid_port() {
        assert_eq!(parse_port("9000"), Ok(9000));
    }

    #[test]
    fn rejects_values_that_are_not_ports() {
        for value in ["", "0", "65536", "-1", "abc"] {
            let error = parse_port(value).unwrap_err();
            assert!(error.contains("PORT must be a number"), "{value}: {error}");
        }
    }
}

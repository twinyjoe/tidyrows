use std::{
    env::{self, VarError},
    net::{IpAddr, Ipv4Addr},
    path::Path,
    sync::Arc,
};

use axum::http::HeaderValue;

use crate::{
    auth::TokenChecker,
    storage::{Bucket, Storage},
};

/// Only this computer can connect.
const DEFAULT_HOST: IpAddr = IpAddr::V4(Ipv4Addr::LOCALHOST);
const DEFAULT_PORT: u16 = 8080;
const DEFAULT_WEB_ORIGIN: &str = "http://localhost:3000";
/// Below `engine/`, where Git ignores it.
const DEFAULT_STORAGE_FOLDER: &str = "data";

pub struct Config {
    pub host: IpAddr,
    pub port: u16,
    pub tokens: TokenChecker,
    pub web_origin: HeaderValue,
    pub storage: Arc<Storage>,
}

impl Config {
    pub fn from_env() -> Result<Self, String> {
        let host = match env::var("HOST") {
            Ok(value) => parse_host(&value)?,
            Err(_) => DEFAULT_HOST,
        };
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

        Ok(Self {
            host,
            port,
            tokens,
            web_origin: parse_origin(&web_origin)?,
            storage: Arc::new(open_storage(|name| env::var(name).ok())?),
        })
    }
}

/// Files stay on this computer unless the settings name a bucket.
pub(crate) fn open_storage(setting: impl Fn(&str) -> Option<String>) -> Result<Storage, String> {
    // Hosts often send an empty text for a setting without a value.
    let setting = |name: &str| setting(name).filter(|value| !value.is_empty());
    match setting("STORAGE_BACKEND").as_deref() {
        None | Some("local") => {
            let folder = setting("STORAGE_LOCAL_PATH");
            let folder = folder.as_deref().unwrap_or(DEFAULT_STORAGE_FOLDER);
            tracing::info!("files are stored in the folder {folder}");
            Storage::local(Path::new(folder))
        }
        Some("s3") => {
            let required = |name: &str| {
                setting(name).ok_or(format!("{name} is missing, see engine/.env.example"))
            };
            let bucket = Bucket {
                endpoint: parse_endpoint(required("S3_ENDPOINT")?)?,
                region: required("S3_REGION")?,
                name: required("S3_BUCKET")?,
                key_id: required("S3_ACCESS_KEY_ID")?,
                secret_key: required("S3_SECRET_ACCESS_KEY")?,
            };
            tracing::info!("files are stored in the bucket {}", bucket.name);
            Storage::bucket(bucket)
        }
        Some(_) => Err("STORAGE_BACKEND must be local or s3".to_string()),
    }
}

/// Files must not cross the internet without encryption. Only a test server on
/// this computer may do without.
fn parse_endpoint(value: String) -> Result<String, String> {
    let is_here = ["http://localhost:", "http://127.0.0.1:"]
        .iter()
        .any(|start| value.starts_with(start));
    if is_here || value.starts_with("https://") {
        return Ok(value);
    }
    Err("S3_ENDPOINT must start with https://".to_string())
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

fn parse_host(value: &str) -> Result<IpAddr, String> {
    value
        .parse()
        .map_err(|_| format!("HOST must be an IP address such as 0.0.0.0, got \"{value}\""))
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
    use super::{open_storage, parse_endpoint, parse_host, parse_origin, parse_port};

    const BUCKET: [(&str, &str); 6] = [
        ("STORAGE_BACKEND", "s3"),
        ("S3_ENDPOINT", "https://s3.example.com"),
        ("S3_REGION", "somewhere-1"),
        ("S3_BUCKET", "files"),
        ("S3_ACCESS_KEY_ID", "key-id"),
        ("S3_SECRET_ACCESS_KEY", "top-secret"),
    ];

    /// Opens the storage with the settings of a bucket, and one of them changed.
    fn open_with(changed: &str, value: &str) -> Result<(), String> {
        open_storage(|name| {
            let (_, usual) = BUCKET.iter().find(|(key, _)| *key == name)?;
            Some(if name == changed { value } else { usual }.to_string())
        })
        .map(|_| ())
    }

    #[test]
    fn a_bucket_needs_all_its_settings() {
        assert_eq!(open_with("", ""), Ok(()));
        for (name, _) in &BUCKET[1..] {
            let error = open_with(name, "").unwrap_err();
            assert!(error.starts_with(&format!("{name} is missing")), "{error}");
            assert!(!error.contains("top-secret"), "{error}");
        }
        // A typing mistake must not quietly store files on a disk that is wiped.
        assert!(open_with("STORAGE_BACKEND", "S3 ").is_err());
    }

    #[test]
    fn a_bucket_needs_an_encrypted_connection() {
        for good in ["https://s3.example.com", "http://localhost:9000"] {
            assert!(parse_endpoint(good.to_string()).is_ok(), "{good}");
        }
        for bad in [
            "http://s3.example.com",
            "http://localhost.example.com",
            "s3.example.com",
        ] {
            assert!(parse_endpoint(bad.to_string()).is_err(), "{bad}");
        }
    }

    #[test]
    fn accepts_a_valid_port() {
        assert_eq!(parse_port("9000"), Ok(9000));
    }

    #[test]
    fn needs_an_ip_address() {
        assert!(parse_host("0.0.0.0").unwrap().is_unspecified());
        assert!(parse_host("::1").unwrap().is_loopback());
        for value in ["", "localhost", "0.0.0.0:80"] {
            assert!(parse_host(value).is_err(), "{value}");
        }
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

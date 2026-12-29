use jsonwebtoken::{Algorithm, DecodingKey, Validation, decode};
use serde::Deserialize;

use crate::error::EngineError;

const ISSUER: &str = "tidyrows-web";
const AUDIENCE: &str = "tidyrows-engine";

/// Two servers never agree exactly on the time.
const CLOCK_DIFFERENCE_SECONDS: u64 = 5;

/// Every Ed25519 public key starts like this in base64. The library does not
/// check it, so it would accept a private key pasted here by mistake.
const PUBLIC_KEY_START: &str = "MCowBQYDK2VwAyEA";
const PUBLIC_KEY_LENGTH: usize = 60;

/// The built-in demo file, which nobody may replace or delete.
pub const SAMPLE_DATASET: &str = "sample";

/// The one thing a token allows.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Scope {
    Upload,
    Analyze,
    Clean,
    Status,
    Preview,
    Download,
    Delete,
}

#[derive(Deserialize)]
pub struct Claims {
    scope: Scope,
    dataset_id: String,
    /// Only in upload tokens: the size of the file that may be sent.
    pub max_bytes: Option<u64>,
    /// Only in tokens for cleaning: the run it works for.
    run_id: Option<String>,
}

/// Checks tokens from the web app. It holds only the public key, so the engine
/// cannot create tokens.
pub struct TokenChecker {
    key: DecodingKey,
    validation: Validation,
}

impl TokenChecker {
    /// Takes an Ed25519 public key as one line of base64. Gives nothing for
    /// anything else.
    pub fn new(public_key: &str) -> Option<Self> {
        if !public_key.starts_with(PUBLIC_KEY_START) || public_key.len() != PUBLIC_KEY_LENGTH {
            return None;
        }
        let pem = format!("-----BEGIN PUBLIC KEY-----\n{public_key}\n-----END PUBLIC KEY-----\n");
        let key = DecodingKey::from_ed_pem(pem.as_bytes()).ok()?;

        // The algorithm is fixed here and never taken from the token.
        let mut validation = Validation::new(Algorithm::EdDSA);
        validation.set_issuer(&[ISSUER]);
        validation.set_audience(&[AUDIENCE]);
        // Without this, a token that leaves out a claim skips its check.
        validation.set_required_spec_claims(&["exp", "iss", "aud"]);
        validation.leeway = CLOCK_DIFFERENCE_SECONDS;

        Some(Self { key, validation })
    }

    /// Accepts a token only for this action on this dataset.
    pub fn check(
        &self,
        token: &str,
        scope: Scope,
        dataset_id: &str,
    ) -> Result<Claims, EngineError> {
        let claims = decode::<Claims>(token, &self.key, &self.validation)
            .map_err(|_| EngineError::InvalidToken)?
            .claims;

        let changes_sample =
            dataset_id == SAMPLE_DATASET && matches!(scope, Scope::Upload | Scope::Delete);
        if claims.scope != scope || claims.dataset_id != dataset_id || changes_sample {
            return Err(EngineError::TokenNotAllowed);
        }
        Ok(claims)
    }

    /// Accepts a token only for this action on this run of this dataset.
    pub fn check_run(
        &self,
        token: &str,
        scope: Scope,
        dataset_id: &str,
        run_id: &str,
    ) -> Result<(), EngineError> {
        let claims = self.check(token, scope, dataset_id)?;
        if claims.run_id.as_deref() == Some(run_id) {
            Ok(())
        } else {
            Err(EngineError::TokenNotAllowed)
        }
    }
}

#[cfg(test)]
pub(crate) mod tests {
    use jsonwebtoken::{EncodingKey, Header, encode, get_current_timestamp};
    use serde_json::{Value, json};

    use super::*;

    // The example key pair printed in RFC 8410, so it protects nothing.
    const PRIVATE_KEY: &str = "MC4CAQAwBQYDK2VwBCIEINTuctv5E1hK1bbY8fdp+K06/nwoy/HU++CXqI9EdVhC";
    pub const PUBLIC_KEY: &str = "MCowBQYDK2VwAyEAGb9ECWmEzf6FQbrBZ9w7lshQhqowtrbLDFw4rXAxZuE=";
    const OTHER_PUBLIC_KEY: &str = "MCowBQYDK2VwAyEA11qYAYKxCrfVS/7TyWQHOg7hcvPapiMlrwIaaPcHURo=";

    /// The agreed claims with a fresh expiry time and the given changes.
    /// `null` removes a claim.
    pub fn claims(changes: Value) -> Value {
        change(include_str!("../../contracts/token.json"), changes)
    }

    pub fn upload_claims(changes: Value) -> Value {
        change(include_str!("../../contracts/upload-token.json"), changes)
    }

    pub fn run_claims(changes: Value) -> Value {
        change(include_str!("../../contracts/run-token.json"), changes)
    }

    fn change(contract: &str, changes: Value) -> Value {
        let mut claims: Value = serde_json::from_str(contract).unwrap();
        let fields = claims.as_object_mut().unwrap();
        fields.insert("exp".into(), (get_current_timestamp() + 60).into());
        for (name, value) in changes.as_object().unwrap() {
            if value.is_null() {
                fields.remove(name);
            } else {
                fields.insert(name.clone(), value.clone());
            }
        }
        claims
    }

    pub fn sign(claims: &Value) -> String {
        let pem =
            format!("-----BEGIN PRIVATE KEY-----\n{PRIVATE_KEY}\n-----END PRIVATE KEY-----\n");
        let key = EncodingKey::from_ed_pem(pem.as_bytes()).unwrap();
        encode(&Header::new(Algorithm::EdDSA), claims, &key).unwrap()
    }

    fn check(token: &str, scope: Scope, dataset_id: &str) -> Result<Claims, EngineError> {
        let checker = TokenChecker::new(PUBLIC_KEY).unwrap();
        checker.check(token, scope, dataset_id)
    }

    #[test]
    fn accepts_the_agreed_token() {
        assert!(check(&sign(&claims(json!({}))), Scope::Analyze, "sample").is_ok());
    }

    #[test]
    fn rejects_a_token_with_a_wrong_or_missing_claim() {
        let now = get_current_timestamp();
        for changes in [
            json!({ "exp": now - 10 }),
            json!({ "exp": null }),
            json!({ "iss": "someone-else" }),
            json!({ "iss": null }),
            json!({ "aud": "another-service" }),
            json!({ "aud": null }),
            json!({ "scope": "everything" }),
            json!({ "scope": null }),
            json!({ "dataset_id": null }),
        ] {
            let result = check(&sign(&claims(changes.clone())), Scope::Analyze, "sample");
            assert!(
                matches!(result, Err(EngineError::InvalidToken)),
                "{changes}"
            );
        }
    }

    #[test]
    fn rejects_a_token_signed_with_another_key() {
        let checker = TokenChecker::new(OTHER_PUBLIC_KEY).unwrap();
        let result = checker.check(&sign(&claims(json!({}))), Scope::Analyze, "sample");
        assert!(matches!(result, Err(EngineError::InvalidToken)));
    }

    #[test]
    fn rejects_other_algorithms() {
        // The public key is not secret, so it must not work as a shared one.
        let key = EncodingKey::from_secret(PUBLIC_KEY.as_bytes()).unwrap();
        let shared = encode(&Header::new(Algorithm::HS256), &claims(json!({})), &key).unwrap();
        // The header is {"alg":"none"}, followed by real claims and no signature.
        let signed = sign(&claims(json!({})));
        let unsigned = format!("eyJhbGciOiJub25lIn0.{}.", signed.split('.').nth(1).unwrap());

        for token in [shared.as_str(), &unsigned, "", "not a token"] {
            let result = check(token, Scope::Analyze, "sample");
            assert!(matches!(result, Err(EngineError::InvalidToken)), "{token}");
        }
    }

    #[test]
    fn a_token_works_for_one_action_on_one_dataset() {
        let token = sign(&claims(json!({ "dataset_id": "a" })));
        assert!(check(&token, Scope::Analyze, "a").is_ok());
        for (scope, dataset_id) in [(Scope::Delete, "a"), (Scope::Analyze, "b")] {
            let result = check(&token, scope, dataset_id);
            assert!(matches!(result, Err(EngineError::TokenNotAllowed)));
        }
    }

    #[test]
    fn nobody_can_replace_or_delete_the_sample() {
        for (name, scope) in [("upload", Scope::Upload), ("delete", Scope::Delete)] {
            let token = sign(&claims(json!({ "scope": name })));
            let result = check(&token, scope, "sample");
            assert!(
                matches!(result, Err(EngineError::TokenNotAllowed)),
                "{name}"
            );
        }
    }

    #[test]
    fn refuses_a_broken_public_key() {
        let cut_off = &PUBLIC_KEY[..56];
        for key in ["", "replace-me", PRIVATE_KEY, cut_off] {
            assert!(TokenChecker::new(key).is_none(), "{key}");
        }
    }
}

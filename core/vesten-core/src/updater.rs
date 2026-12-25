use minisign_verify::{PublicKey, Signature};

use crate::error::VestenError;

pub const APP_VERSION: &str = env!("CARGO_PKG_VERSION");
pub const UPDATER_PUBKEY_B64: &str = "dW50cnVzdGVkIGNvbW1lbnQ6IG1pbmlzaWduIHB1YmxpYyBrZXk6IDNBNEIzRDQ3OEZCRjlFQUIKUldTcm5yK1BSejFMT3VqSkpTV09qZTZqY1BZa3Z2ZWRSL2tRSWJDQ2JWMkRGVWdPQjNWZmhnOGkK";

pub fn compare_semver(left: &str, right: &str) -> i32 {
    let parse = |raw: &str| -> Vec<u64> {
        let trimmed = raw.trim();
        let stripped = trimmed
            .strip_prefix("native-v")
            .or_else(|| trimmed.strip_prefix("native-V"))
            .unwrap_or(trimmed);
        stripped
            .trim_start_matches(['v', 'V'])
            .split('-')
            .next()
            .unwrap_or("")
            .split('.')
            .map(|seg| seg.parse::<u64>().unwrap_or(0))
            .collect()
    };
    let a = parse(left);
    let b = parse(right);
    let len = a.len().max(b.len()).max(3);
    for idx in 0..len {
        let da = *a.get(idx).unwrap_or(&0);
        let db = *b.get(idx).unwrap_or(&0);
        if da != db {
            return if da > db { 1 } else { -1 };
        }
    }
    0
}

pub fn is_newer_version(candidate: &str, current: &str) -> bool {
    compare_semver(candidate, current) > 0
}

pub fn verify_minisign(payload: &[u8], signature_text: &str, pubkey_b64: &str) -> Result<(), VestenError> {
    let pk_box = PublicKey::from_base64(pubkey_b64.trim())
        .map_err(|e| VestenError::Crypto(format!("Invalid updater public key: {e}")))?;
    let sig = Signature::decode(signature_text.trim())
        .map_err(|e| VestenError::Crypto(format!("Invalid updater signature: {e}")))?;
    pk_box
        .verify(payload, &sig, false)
        .map_err(|e| VestenError::Crypto(format!("Update signature verification failed: {e}")))
}

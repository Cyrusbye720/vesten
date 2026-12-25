use argon2::{Algorithm, Argon2, Params, Version};
use base64::engine::general_purpose::{STANDARD, URL_SAFE_NO_PAD};
use base64::Engine;
use blake2::digest::consts::U32;
use blake2::{Blake2b, Digest};
use chacha20poly1305::aead::{Aead, KeyInit};
use chacha20poly1305::{XChaCha20Poly1305, XNonce};
use crypto_box::aead::OsRng;
use crypto_box::{PublicKey as BoxPublicKey, SecretKey as BoxSecretKey};
use ed25519_dalek::SigningKey;
use rand_core::RngCore;
use serde::{Deserialize, Serialize};
use sha2::{Sha256, Sha512};
use unicode_normalization::UnicodeNormalization;

use crate::error::VestenError;

const SALT_BYTES: usize = 16;
const KEY_BYTES: usize = 32;
const NONCE_BYTES: usize = 24;
const RECOVERY_ALPHABET: &[u8] = b"ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const RECOVERY_CODE_LENGTH: usize = 16;
const RECOVERY_CODE_COUNT: usize = 10;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[cfg_attr(feature = "ffi", derive(uniffi::Record))]
pub struct KeyRing {
    #[serde(rename = "boxPublicKey")]
    pub box_public_key: String,
    #[serde(rename = "boxPrivateKey")]
    pub box_private_key: String,
    #[serde(rename = "signPublicKey")]
    pub sign_public_key: String,
    #[serde(rename = "signPrivateKey")]
    pub sign_private_key: String,
    #[serde(rename = "profileKey")]
    pub profile_key: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[cfg_attr(feature = "ffi", derive(uniffi::Record))]
pub struct CipherEnvelope {
    pub ciphertext: String,
    pub nonce: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[cfg_attr(feature = "ffi", derive(uniffi::Record))]
pub struct DerivedMaster {
    pub auth_key: String,
    pub wrap_key: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[cfg_attr(feature = "ffi", derive(uniffi::Record))]
pub struct ProfileData {
    #[serde(rename = "displayName")]
    pub display_name: String,
    pub bio: String,
    pub status: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[cfg_attr(feature = "ffi", derive(uniffi::Record))]
pub struct RecoveryCodeEntry {
    pub hash: String,
    #[serde(rename = "wrappedBackup")]
    pub wrapped_backup: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[cfg_attr(feature = "ffi", derive(uniffi::Record))]
pub struct RecoveryKit {
    pub codes: Vec<String>,
    pub entries: Vec<RecoveryCodeEntry>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[cfg_attr(feature = "ffi", derive(uniffi::Record))]
pub struct CrewInviteWrap {
    pub link_secret: String,
    pub wrapped_key_blob: String,
}

#[derive(Debug, Serialize, Deserialize)]
struct PackedEnvelope {
    n: String,
    c: String,
}

#[derive(Debug, Serialize, Deserialize)]
struct WrappedRingPayload {
    v: u32,
    ring: KeyRing,
}

fn b64_encode(bytes: &[u8]) -> String {
    STANDARD.encode(bytes)
}

fn b64_decode(input: &str) -> Result<Vec<u8>, VestenError> {
    STANDARD
        .decode(input.trim())
        .map_err(|_| VestenError::Crypto("Invalid base64 value".to_string()))
}

fn key_array(key_b64: &str) -> Result<[u8; KEY_BYTES], VestenError> {
    let raw = b64_decode(key_b64)?;
    raw.try_into()
        .map_err(|_| VestenError::Crypto("Expected 32-byte key".to_string()))
}

fn nonce_array(nonce_b64: &str) -> Result<[u8; NONCE_BYTES], VestenError> {
    let raw = b64_decode(nonce_b64)?;
    raw.try_into()
        .map_err(|_| VestenError::Crypto("Expected 24-byte nonce".to_string()))
}

pub fn random_bytes_base64(length: usize) -> String {
    let mut buf = vec![0u8; length];
    OsRng.fill_bytes(&mut buf);
    b64_encode(&buf)
}

pub fn new_salt() -> String {
    random_bytes_base64(SALT_BYTES)
}

pub fn create_conversation_key() -> String {
    random_bytes_base64(KEY_BYTES)
}

pub fn generate_id() -> String {
    uuid::Uuid::new_v4().to_string()
}

pub fn derive_master(password: &str, salt_b64: &str) -> Result<DerivedMaster, VestenError> {
    let normalized: String = password.nfkc().collect();
    let salt = b64_decode(salt_b64)?;
    if salt.len() != SALT_BYTES {
        return Err(VestenError::Crypto("Expected 16-byte salt".to_string()));
    }
    let params = Params::new(65536, 2, 1, Some(64))
        .map_err(|e| VestenError::Crypto(format!("Invalid Argon2 parameters: {e}")))?;
    let argon = Argon2::new(Algorithm::Argon2id, Version::V0x13, params);
    let mut output = [0u8; 64];
    argon
        .hash_password_into(normalized.as_bytes(), &salt, &mut output)
        .map_err(|e| VestenError::Crypto(format!("Key derivation failed: {e}")))?;
    Ok(DerivedMaster {
        auth_key: b64_encode(&output[..KEY_BYTES]),
        wrap_key: b64_encode(&output[KEY_BYTES..]),
    })
}

pub fn create_key_ring() -> KeyRing {
    let box_secret = BoxSecretKey::generate(&mut OsRng);
    let box_public = box_secret.public_key();
    let sign_secret = SigningKey::generate(&mut OsRng);
    let sign_public = sign_secret.verifying_key();
    let mut sign_full = [0u8; 64];
    sign_full[..32].copy_from_slice(&sign_secret.to_bytes());
    sign_full[32..].copy_from_slice(sign_public.as_bytes());
    let mut profile_key = [0u8; KEY_BYTES];
    OsRng.fill_bytes(&mut profile_key);
    KeyRing {
        box_public_key: b64_encode(box_public.as_bytes()),
        box_private_key: b64_encode(&box_secret.to_bytes()),
        sign_public_key: b64_encode(sign_public.as_bytes()),
        sign_private_key: b64_encode(&sign_full),
        profile_key: b64_encode(&profile_key),
    }
}

pub fn encrypt_bytes_with_key(key_b64: &str, plaintext: &[u8]) -> Result<CipherEnvelope, VestenError> {
    let key = key_array(key_b64)?;
    let cipher = XChaCha20Poly1305::new((&key).into());
    let mut nonce = [0u8; NONCE_BYTES];
    OsRng.fill_bytes(&mut nonce);
    let ciphertext = cipher
        .encrypt(XNonce::from_slice(&nonce), plaintext)
        .map_err(|_| VestenError::Crypto("Encryption failed".to_string()))?;
    Ok(CipherEnvelope {
        ciphertext: b64_encode(&ciphertext),
        nonce: b64_encode(&nonce),
    })
}

pub fn decrypt_bytes_with_key(key_b64: &str, envelope: &CipherEnvelope) -> Result<Vec<u8>, VestenError> {
    let key = key_array(key_b64)?;
    let nonce = nonce_array(&envelope.nonce)?;
    let ciphertext = b64_decode(&envelope.ciphertext)?;
    let cipher = XChaCha20Poly1305::new((&key).into());
    cipher
        .decrypt(XNonce::from_slice(&nonce), ciphertext.as_slice())
        .map_err(|_| VestenError::Crypto("Decryption failed".to_string()))
}

pub fn encrypt_with_key(key_b64: &str, plaintext: &str) -> Result<CipherEnvelope, VestenError> {
    encrypt_bytes_with_key(key_b64, plaintext.as_bytes())
}

pub fn decrypt_with_key(key_b64: &str, envelope: &CipherEnvelope) -> Result<String, VestenError> {
    let bytes = decrypt_bytes_with_key(key_b64, envelope)?;
    String::from_utf8(bytes).map_err(|_| VestenError::Crypto("Decrypted text is not valid UTF-8".to_string()))
}

pub fn pack_envelope(envelope: &CipherEnvelope) -> Result<String, VestenError> {
    let packed = PackedEnvelope {
        n: envelope.nonce.clone(),
        c: envelope.ciphertext.clone(),
    };
    let json = serde_json::to_vec(&packed)
        .map_err(|_| VestenError::Crypto("Envelope serialization failed".to_string()))?;
    Ok(b64_encode(&json))
}

pub fn unpack_envelope(packed: &str) -> Result<CipherEnvelope, VestenError> {
    let raw = b64_decode(packed)?;
    let parsed: PackedEnvelope = serde_json::from_slice(&raw)
        .map_err(|_| VestenError::Crypto("Malformed encrypted envelope".to_string()))?;
    if parsed.n.is_empty() || parsed.c.is_empty() {
        return Err(VestenError::Crypto("Malformed encrypted envelope".to_string()));
    }
    Ok(CipherEnvelope {
        nonce: parsed.n,
        ciphertext: parsed.c,
    })
}

pub fn wrap_key_for(secret_b64: &str, recipient_public_key_b64: &str) -> Result<String, VestenError> {
    let secret = b64_decode(secret_b64)?;
    let pub_bytes: [u8; 32] = b64_decode(recipient_public_key_b64)?
        .try_into()
        .map_err(|_| VestenError::Crypto("Invalid recipient public key".to_string()))?;
    let recipient_pub = BoxPublicKey::from(pub_bytes);
    let sealed = recipient_pub
        .seal(&mut OsRng, &secret)
        .map_err(|_| VestenError::Crypto("Unable to seal key".to_string()))?;
    Ok(b64_encode(&sealed))
}

pub fn unwrap_key_for(
    wrapped_b64: &str,
    _public_key_b64: &str,
    private_key_b64: &str,
) -> Result<String, VestenError> {
    let sealed = b64_decode(wrapped_b64)?;
    let priv_bytes: [u8; 32] = b64_decode(private_key_b64)?
        .try_into()
        .map_err(|_| VestenError::Crypto("Invalid private key".to_string()))?;
    let secret = BoxSecretKey::from(priv_bytes);
    let opened = secret
        .unseal(&sealed)
        .map_err(|_| VestenError::Crypto("Unable to unlock shared key".to_string()))?;
    if opened.len() != KEY_BYTES {
        return Err(VestenError::Crypto("Unable to unlock shared key".to_string()));
    }
    Ok(b64_encode(&opened))
}

pub fn wrap_key_ring(key_ring: &KeyRing, wrapping_key_b64: &str) -> Result<String, VestenError> {
    let payload = WrappedRingPayload {
        v: 1,
        ring: key_ring.clone(),
    };
    let json = serde_json::to_string(&payload)
        .map_err(|_| VestenError::Crypto("Failed to encode key ring".to_string()))?;
    let envelope = encrypt_with_key(wrapping_key_b64, &json)?;
    pack_envelope(&envelope)
}

pub fn unwrap_key_ring(packed: &str, wrapping_key_b64: &str) -> Result<KeyRing, VestenError> {
    let envelope = unpack_envelope(packed)?;
    let json = decrypt_with_key(wrapping_key_b64, &envelope)?;
    let parsed: WrappedRingPayload = serde_json::from_str(&json)
        .map_err(|_| VestenError::Crypto("Key backup is not in the expected format".to_string()))?;
    Ok(parsed.ring)
}

pub fn wrap_crew_invite_key(crew_key_b64: &str) -> Result<CrewInviteWrap, VestenError> {
    let mut raw_secret = [0u8; KEY_BYTES];
    OsRng.fill_bytes(&mut raw_secret);
    let link_secret = URL_SAFE_NO_PAD.encode(raw_secret);
    let wrapping_key = b64_encode(&Sha256::digest(format!("hearth-invite-v1:{link_secret}").as_bytes()));
    let envelope = encrypt_with_key(&wrapping_key, crew_key_b64)?;
    let wrapped_key_blob = pack_envelope(&envelope)?;
    Ok(CrewInviteWrap {
        link_secret,
        wrapped_key_blob,
    })
}

pub fn unwrap_crew_invite_key(wrapped_key_blob: &str, link_secret: &str) -> Result<String, VestenError> {
    let wrapping_key = b64_encode(&Sha256::digest(format!("hearth-invite-v1:{link_secret}").as_bytes()));
    let envelope = unpack_envelope(wrapped_key_blob)?;
    decrypt_with_key(&wrapping_key, &envelope)
}

pub fn normalize_recovery_code(input: &str) -> String {
    input
        .to_ascii_uppercase()
        .chars()
        .filter(|ch| ch.is_ascii_alphanumeric())
        .collect()
}

pub fn format_recovery_code(normalized: &str) -> String {
    let mut out = String::new();
    for (idx, ch) in normalized.chars().enumerate() {
        if idx > 0 && idx % 4 == 0 {
            out.push('-');
        }
        out.push(ch);
    }
    out
}

pub fn hash_recovery_code(code: &str) -> String {
    let normalized = normalize_recovery_code(code);
    hex::encode(Sha256::digest(normalized.as_bytes()))
}

fn recovery_code_key(code: &str) -> String {
    let normalized = normalize_recovery_code(code);
    b64_encode(&Sha256::digest(normalized.as_bytes()))
}

pub fn generate_recovery_kit(key_ring: &KeyRing) -> Result<RecoveryKit, VestenError> {
    let mut codes = Vec::with_capacity(RECOVERY_CODE_COUNT);
    let mut entries = Vec::with_capacity(RECOVERY_CODE_COUNT);
    for _ in 0..RECOVERY_CODE_COUNT {
        let mut raw = String::with_capacity(RECOVERY_CODE_LENGTH);
        let mut rand_buf = [0u8; 1];
        for _ in 0..RECOVERY_CODE_LENGTH {
            let idx = loop {
                OsRng.fill_bytes(&mut rand_buf);
                let byte = rand_buf[0];
                let limit = u8::MAX - (u8::MAX % RECOVERY_ALPHABET.len() as u8);
                if byte < limit {
                    break (byte as usize) % RECOVERY_ALPHABET.len();
                }
            };
            raw.push(RECOVERY_ALPHABET[idx] as char);
        }
        let formatted = format_recovery_code(&raw);
        let hash = hash_recovery_code(&formatted);
        let wrapped_backup = wrap_key_ring(key_ring, &recovery_code_key(&formatted))?;
        codes.push(formatted);
        entries.push(RecoveryCodeEntry {
            hash,
            wrapped_backup,
        });
    }
    Ok(RecoveryKit { codes, entries })
}

pub fn recover_key_ring(key_ring_backup_packed: &str, code: &str) -> Result<KeyRing, VestenError> {
    unwrap_key_ring(key_ring_backup_packed, &recovery_code_key(code))
}

pub fn encrypt_profile(profile_key_b64: &str, profile: &ProfileData) -> Result<CipherEnvelope, VestenError> {
    let json = serde_json::to_string(profile)
        .map_err(|_| VestenError::Crypto("Profile serialization failed".to_string()))?;
    encrypt_with_key(profile_key_b64, &json)
}

pub fn decrypt_profile(profile_key_b64: &str, envelope: &CipherEnvelope) -> Result<ProfileData, VestenError> {
    let json = decrypt_with_key(profile_key_b64, envelope)?;
    let value: serde_json::Value = serde_json::from_str(&json)
        .map_err(|_| VestenError::Crypto("Profile payload invalid".to_string()))?;
    Ok(ProfileData {
        display_name: value
            .get("displayName")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string(),
        bio: value
            .get("bio")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string(),
        status: value
            .get("status")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string(),
    })
}

pub fn encrypt_blob(key_b64: &str, bytes: &[u8]) -> Result<Vec<u8>, VestenError> {
    let key = key_array(key_b64)?;
    let cipher = XChaCha20Poly1305::new((&key).into());
    let mut nonce = [0u8; NONCE_BYTES];
    OsRng.fill_bytes(&mut nonce);
    let ciphertext = cipher
        .encrypt(XNonce::from_slice(&nonce), bytes)
        .map_err(|_| VestenError::Crypto("Blob encryption failed".to_string()))?;
    let mut combined = Vec::with_capacity(NONCE_BYTES + ciphertext.len());
    combined.extend_from_slice(&nonce);
    combined.extend_from_slice(&ciphertext);
    Ok(combined)
}

pub fn decrypt_blob(key_b64: &str, combined: &[u8]) -> Result<Vec<u8>, VestenError> {
    if combined.len() <= NONCE_BYTES {
        return Err(VestenError::Crypto("Encrypted file is incomplete".to_string()));
    }
    let key = key_array(key_b64)?;
    let nonce = XNonce::from_slice(&combined[..NONCE_BYTES]);
    let cipher = XChaCha20Poly1305::new((&key).into());
    cipher
        .decrypt(nonce, &combined[NONCE_BYTES..])
        .map_err(|_| VestenError::Crypto("Blob decryption failed".to_string()))
}

fn key_fingerprint(box_pub_b64: &str, sign_pub_b64: &str) -> Result<[u8; 32], VestenError> {
    let box_bytes = b64_decode(box_pub_b64)?;
    let sign_bytes = b64_decode(sign_pub_b64)?;
    let mut hasher = Blake2b::<U32>::new();
    hasher.update(&box_bytes);
    hasher.update(&sign_bytes);
    Ok(hasher.finalize().into())
}

pub fn compute_safety_number(
    my_box_pub: &str,
    my_sign_pub: &str,
    their_box_pub: &str,
    their_sign_pub: &str,
) -> Result<Vec<String>, VestenError> {
    let mine = key_fingerprint(my_box_pub, my_sign_pub)?;
    let theirs = key_fingerprint(their_box_pub, their_sign_pub)?;
    let (first, second) = if mine <= theirs { (mine, theirs) } else { (theirs, mine) };
    let mut hasher = Sha512::new();
    hasher.update(b"HearthSafetyV1");
    hasher.update(first);
    hasher.update(second);
    let digest = hasher.finalize();
    let mut groups = Vec::with_capacity(12);
    for idx in 0..12 {
        let mut value: u64 = 0;
        for byte_idx in 0..4 {
            value = (value * 256 + digest[idx * 4 + byte_idx] as u64) % 100_000;
        }
        groups.push(format!("{value:05}"));
    }
    Ok(groups)
}

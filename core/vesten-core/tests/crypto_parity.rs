use serde::Deserialize;
use vesten_core::crypto::{
    compute_safety_number, decrypt_blob, decrypt_with_key, derive_master, encrypt_blob,
    generate_recovery_kit, hash_recovery_code, recover_key_ring, unwrap_crew_invite_key,
    unwrap_key_for, unwrap_key_ring, CipherEnvelope, KeyRing,
};
use vesten_core::updater::{compare_semver, is_newer_version};

#[derive(Deserialize)]
struct Vector {
    salt: String,
    pw: String,
    #[serde(rename = "authKey")]
    auth_key: String,
    #[serde(rename = "wrapKey")]
    wrap_key: String,
    #[serde(rename = "ringA")]
    ring_a: KeyRing,
    #[serde(rename = "ringB")]
    ring_b: KeyRing,
    sealed: String,
    safety: Vec<String>,
    #[serde(rename = "wrappedRing")]
    wrapped_ring: String,
    msg: CipherEnvelope,
    #[serde(rename = "inviteSecret")]
    invite_secret: String,
    #[serde(rename = "inviteWrapped")]
    invite_wrapped: String,
    #[serde(rename = "codeHash")]
    code_hash: String,
}

#[test]
fn matches_web_libsodium_vectors() {
    let raw = include_str!("vectors.json");
    let v: Vector = serde_json::from_str(raw).expect("valid vectors json");

    let derived = derive_master(&v.pw, &v.salt).expect("derive master");
    assert_eq!(derived.auth_key, v.auth_key);
    assert_eq!(derived.wrap_key, v.wrap_key);

    let unwrapped_ring = unwrap_key_ring(&v.wrapped_ring, &v.wrap_key).expect("unwrap ring");
    assert_eq!(unwrapped_ring, v.ring_a);

    let unsealed = unwrap_key_for(
        &v.sealed,
        &v.ring_b.box_public_key,
        &v.ring_b.box_private_key,
    )
    .expect("unseal shared key");
    assert_eq!(unsealed, v.ring_a.profile_key);

    let plaintext = decrypt_with_key(&v.ring_a.profile_key, &v.msg).expect("decrypt message");
    assert_eq!(plaintext, r#"{"kind":"text","text":"crystal clear vesten"}"#);

    let safety = compute_safety_number(
        &v.ring_a.box_public_key,
        &v.ring_a.sign_public_key,
        &v.ring_b.box_public_key,
        &v.ring_b.sign_public_key,
    )
    .expect("safety number");
    assert_eq!(safety, v.safety);

    let invite_key =
        unwrap_crew_invite_key(&v.invite_wrapped, &v.invite_secret).expect("unwrap invite");
    assert_eq!(invite_key, v.ring_a.profile_key);

    assert_eq!(hash_recovery_code("ab23-cd45-ef67-gh89"), v.code_hash);
}

#[test]
fn recovery_kit_and_blobs_round_trip() {
    let ring = vesten_core::crypto::create_key_ring();
    let kit = generate_recovery_kit(&ring).expect("kit");
    assert_eq!(kit.codes.len(), 10);
    let recovered = recover_key_ring(&kit.entries[0].wrapped_backup, &kit.codes[0]).expect("recover");
    assert_eq!(recovered, ring);

    let data = b"encrypted frost media payload";
    let blob = encrypt_blob(&ring.profile_key, data).expect("encrypt blob");
    let opened = decrypt_blob(&ring.profile_key, &blob).expect("decrypt blob");
    assert_eq!(opened, data);
}

#[test]
fn semver_comparison_works() {
    assert_eq!(compare_semver("v0.3.0", "0.2.7"), 1);
    assert_eq!(compare_semver("0.2.7", "0.2.7"), 0);
    assert_eq!(compare_semver("0.2.6", "0.2.7"), -1);
    assert!(is_newer_version("0.3.0", "0.2.7"));
    assert!(!is_newer_version("0.2.7", "0.2.7"));
}

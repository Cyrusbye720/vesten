use crate::crypto::{
    compute_safety_number, create_conversation_key, create_key_ring, decrypt_blob, decrypt_profile,
    decrypt_with_key, derive_master, encrypt_blob, encrypt_profile, encrypt_with_key, generate_id,
    generate_recovery_kit, hash_recovery_code, new_salt, recover_key_ring, unwrap_crew_invite_key,
    unwrap_key_for, unwrap_key_ring, wrap_crew_invite_key, wrap_key_for, wrap_key_ring,
    CipherEnvelope, CrewInviteWrap, DerivedMaster, KeyRing, ProfileData, RecoveryKit,
};
use crate::error::VestenError;
use crate::helpers::{
    build_plan_ics, decrypt_chat_payload, decrypt_comment_text, decrypt_crew_meta,
    decrypt_moment_content, decrypt_plan, decrypt_reaction, decrypt_rsvp, decrypt_warm_emoji,
    encrypt_comment_text, encrypt_crew_meta, encrypt_media_message, encrypt_moment_content,
    encrypt_plan, encrypt_reaction, encrypt_rsvp, encrypt_text_message, encrypt_warm_emoji,
    validate_handle,
};
use crate::types::{
    DecryptedChatPayload, DecryptedCrewMeta, DecryptedMomentContent, DecryptedPlan,
};
use crate::updater::{compare_semver, is_newer_version, APP_VERSION};

#[uniffi::export]
pub fn vesten_app_version() -> String {
    APP_VERSION.to_string()
}

#[uniffi::export]
pub fn vesten_new_salt() -> String {
    new_salt()
}

#[uniffi::export]
pub fn vesten_new_id() -> String {
    generate_id()
}

#[uniffi::export]
pub fn vesten_new_conversation_key() -> String {
    create_conversation_key()
}

#[uniffi::export]
pub fn vesten_derive_master(password: String, salt_b64: String) -> Result<DerivedMaster, VestenError> {
    derive_master(&password, &salt_b64)
}

#[uniffi::export]
pub fn vesten_create_key_ring() -> KeyRing {
    create_key_ring()
}

#[uniffi::export]
pub fn vesten_wrap_key_ring(ring: KeyRing, wrapping_key_b64: String) -> Result<String, VestenError> {
    wrap_key_ring(&ring, &wrapping_key_b64)
}

#[uniffi::export]
pub fn vesten_unwrap_key_ring(packed: String, wrapping_key_b64: String) -> Result<KeyRing, VestenError> {
    unwrap_key_ring(&packed, &wrapping_key_b64)
}

#[uniffi::export]
pub fn vesten_generate_recovery_kit(ring: KeyRing) -> Result<RecoveryKit, VestenError> {
    generate_recovery_kit(&ring)
}

#[uniffi::export]
pub fn vesten_hash_recovery_code(code: String) -> String {
    hash_recovery_code(&code)
}

#[uniffi::export]
pub fn vesten_recover_key_ring(wrapped_backup: String, code: String) -> Result<KeyRing, VestenError> {
    recover_key_ring(&wrapped_backup, &code)
}

#[uniffi::export]
pub fn vesten_wrap_key_for(secret_b64: String, recipient_pub_b64: String) -> Result<String, VestenError> {
    wrap_key_for(&secret_b64, &recipient_pub_b64)
}

#[uniffi::export]
pub fn vesten_unwrap_key_for(
    wrapped_b64: String,
    pub_b64: String,
    priv_b64: String,
) -> Result<String, VestenError> {
    unwrap_key_for(&wrapped_b64, &pub_b64, &priv_b64)
}

#[uniffi::export]
pub fn vesten_encrypt_profile(profile_key_b64: String, profile: ProfileData) -> Result<CipherEnvelope, VestenError> {
    encrypt_profile(&profile_key_b64, &profile)
}

#[uniffi::export]
pub fn vesten_decrypt_profile(
    profile_key_b64: String,
    envelope: CipherEnvelope,
) -> Result<ProfileData, VestenError> {
    decrypt_profile(&profile_key_b64, &envelope)
}

#[uniffi::export]
pub fn vesten_encrypt_text(key_b64: String, plaintext: String) -> Result<CipherEnvelope, VestenError> {
    encrypt_with_key(&key_b64, &plaintext)
}

#[uniffi::export]
pub fn vesten_decrypt_text(key_b64: String, envelope: CipherEnvelope) -> Result<String, VestenError> {
    decrypt_with_key(&key_b64, &envelope)
}

#[uniffi::export]
pub fn vesten_encrypt_message(conv_key_b64: String, text: String) -> Result<CipherEnvelope, VestenError> {
    encrypt_text_message(&conv_key_b64, &text)
}

#[uniffi::export]
pub fn vesten_encrypt_media_message(
    conv_key_b64: String,
    text: String,
    media_id: String,
    media_name: String,
    media_mime: String,
    media_kind: String,
    media_size: u64,
) -> Result<CipherEnvelope, VestenError> {
    encrypt_media_message(&conv_key_b64, &text, &media_id, &media_name, &media_mime, &media_kind, media_size)
}

#[uniffi::export]
pub fn vesten_decrypt_reaction(conv_key_b64: String, envelope: CipherEnvelope) -> Result<String, VestenError> {
    decrypt_reaction(&conv_key_b64, &envelope)
}

#[uniffi::export]
pub fn vesten_encrypt_plan(conv_key_b64: String, plan: DecryptedPlan) -> Result<CipherEnvelope, VestenError> {
    encrypt_plan(&conv_key_b64, &plan)
}

#[uniffi::export]
pub fn vesten_decrypt_warm(moment_key_b64: String, envelope: CipherEnvelope) -> Result<String, VestenError> {
    decrypt_warm_emoji(&moment_key_b64, &envelope)
}

#[uniffi::export]
pub fn vesten_build_plan_ics(
    id: String,
    title: String,
    starts_at_iso: String,
    location: String,
    notes: String,
    conversation_title: String,
) -> String {
    build_plan_ics(&id, &title, &starts_at_iso, &location, &notes, &conversation_title)
}

#[uniffi::export]
pub fn vesten_decrypt_message(
    conv_key_b64: String,
    envelope: CipherEnvelope,
) -> Result<DecryptedChatPayload, VestenError> {
    decrypt_chat_payload(&conv_key_b64, &envelope)
}

#[uniffi::export]
pub fn vesten_encrypt_reaction(conv_key_b64: String, emoji: String) -> Result<CipherEnvelope, VestenError> {
    encrypt_reaction(&conv_key_b64, &emoji)
}

#[uniffi::export]
pub fn vesten_encrypt_crew_meta(conv_key_b64: String, meta: DecryptedCrewMeta) -> Result<CipherEnvelope, VestenError> {
    encrypt_crew_meta(&conv_key_b64, &meta)
}

#[uniffi::export]
pub fn vesten_decrypt_crew_meta(
    conv_key_b64: String,
    envelope: CipherEnvelope,
) -> Result<DecryptedCrewMeta, VestenError> {
    decrypt_crew_meta(&conv_key_b64, &envelope)
}

#[uniffi::export]
pub fn vesten_encrypt_moment(
    moment_key_b64: String,
    content: DecryptedMomentContent,
) -> Result<CipherEnvelope, VestenError> {
    encrypt_moment_content(&moment_key_b64, &content)
}

#[uniffi::export]
pub fn vesten_decrypt_moment(
    moment_key_b64: String,
    envelope: CipherEnvelope,
) -> Result<DecryptedMomentContent, VestenError> {
    decrypt_moment_content(&moment_key_b64, &envelope)
}

#[uniffi::export]
pub fn vesten_encrypt_comment(moment_key_b64: String, text: String) -> Result<CipherEnvelope, VestenError> {
    encrypt_comment_text(&moment_key_b64, &text)
}

#[uniffi::export]
pub fn vesten_decrypt_comment(moment_key_b64: String, envelope: CipherEnvelope) -> Result<String, VestenError> {
    decrypt_comment_text(&moment_key_b64, &envelope)
}

#[uniffi::export]
pub fn vesten_encrypt_warm(moment_key_b64: String, emoji: String) -> Result<CipherEnvelope, VestenError> {
    encrypt_warm_emoji(&moment_key_b64, &emoji)
}

#[uniffi::export]
pub fn vesten_decrypt_plan(conv_key_b64: String, envelope: CipherEnvelope) -> Result<DecryptedPlan, VestenError> {
    decrypt_plan(&conv_key_b64, &envelope)
}

#[uniffi::export]
pub fn vesten_encrypt_rsvp(conv_key_b64: String, status: String) -> Result<CipherEnvelope, VestenError> {
    encrypt_rsvp(&conv_key_b64, &status)
}

#[uniffi::export]
pub fn vesten_decrypt_rsvp(conv_key_b64: String, envelope: CipherEnvelope) -> Result<String, VestenError> {
    decrypt_rsvp(&conv_key_b64, &envelope)
}

#[uniffi::export]
pub fn vesten_encrypt_blob(key_b64: String, data: Vec<u8>) -> Result<Vec<u8>, VestenError> {
    encrypt_blob(&key_b64, &data)
}

#[uniffi::export]
pub fn vesten_decrypt_blob(key_b64: String, combined: Vec<u8>) -> Result<Vec<u8>, VestenError> {
    decrypt_blob(&key_b64, &combined)
}

#[uniffi::export]
pub fn vesten_wrap_crew_invite(crew_key_b64: String) -> Result<CrewInviteWrap, VestenError> {
    wrap_crew_invite_key(&crew_key_b64)
}

#[uniffi::export]
pub fn vesten_unwrap_crew_invite(wrapped_blob: String, link_secret: String) -> Result<String, VestenError> {
    unwrap_crew_invite_key(&wrapped_blob, &link_secret)
}

#[uniffi::export]
pub fn vesten_safety_number(
    my_box_pub: String,
    my_sign_pub: String,
    their_box_pub: String,
    their_sign_pub: String,
) -> Result<Vec<String>, VestenError> {
    compute_safety_number(&my_box_pub, &my_sign_pub, &their_box_pub, &their_sign_pub)
}

#[uniffi::export]
pub fn vesten_compare_semver(left: String, right: String) -> i32 {
    compare_semver(&left, &right)
}

#[uniffi::export]
pub fn vesten_is_newer_version(candidate: String, current: String) -> bool {
    is_newer_version(&candidate, &current)
}

#[uniffi::export]
pub fn vesten_validate_handle(handle: String) -> Option<String> {
    validate_handle(&handle)
}

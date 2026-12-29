use serde::{Deserialize, Serialize};

use crate::crypto::CipherEnvelope;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(feature = "ffi", derive(uniffi::Record))]
pub struct SessionUser {
    pub id: String,
    pub handle: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(feature = "ffi", derive(uniffi::Record))]
pub struct UserSettings {
    pub discoverable: bool,
    #[serde(rename = "presenceVisible")]
    pub presence_visible: bool,
    #[serde(rename = "typingEnabled")]
    pub typing_enabled: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(feature = "ffi", derive(uniffi::Record))]
pub struct MeUser {
    pub id: String,
    pub handle: String,
    #[serde(rename = "createdAt")]
    pub created_at: String,
    #[serde(rename = "avatarMediaId")]
    pub avatar_media_id: Option<String>,
    pub settings: UserSettings,
    pub profile: Option<CipherEnvelope>,
    #[serde(rename = "handleChangeAllowedAt")]
    pub handle_change_allowed_at: Option<String>,
    #[serde(rename = "stepUp")]
    pub step_up: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(feature = "ffi", derive(uniffi::Record))]
pub struct AuthResult {
    pub user: SessionUser,
    #[serde(rename = "keyBackup")]
    pub key_backup: Option<String>,
    #[serde(rename = "kdfSalt")]
    pub kdf_salt: Option<String>,
    pub token: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(feature = "ffi", derive(uniffi::Record))]
pub struct RawFriend {
    pub id: String,
    pub handle: String,
    #[serde(rename = "pubBox")]
    pub pub_box: String,
    #[serde(rename = "pubSign")]
    pub pub_sign: String,
    #[serde(rename = "innerCircle")]
    pub inner_circle: bool,
    pub online: bool,
    #[serde(rename = "lastSeenAt", default)]
    pub last_seen_at: Option<String>,
    #[serde(rename = "avatarMediaId")]
    pub avatar_media_id: Option<String>,
    #[serde(rename = "wrappedKey")]
    pub wrapped_key: Option<String>,
    pub profile: Option<CipherEnvelope>,
    #[serde(rename = "needsMyKey")]
    pub needs_my_key: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(feature = "ffi", derive(uniffi::Record))]
pub struct FriendRequestItem {
    #[serde(rename = "requestId")]
    pub request_id: String,
    pub id: String,
    pub handle: String,
    #[serde(default)]
    pub note: String,
    #[serde(rename = "createdAt")]
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(feature = "ffi", derive(uniffi::Record))]
pub struct FriendsResponse {
    pub friends: Vec<RawFriend>,
    pub incoming: Vec<FriendRequestItem>,
    pub outgoing: Vec<FriendRequestItem>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(feature = "ffi", derive(uniffi::Record))]
pub struct LookupUser {
    pub id: String,
    pub handle: String,
    #[serde(rename = "isSelf")]
    pub is_self: bool,
    #[serde(rename = "isFriend")]
    pub is_friend: bool,
    #[serde(rename = "blockedByMe", default)]
    pub blocked_by_me: bool,
    #[serde(rename = "outgoingRequestId")]
    pub outgoing_request_id: Option<String>,
    #[serde(rename = "incomingRequestId")]
    pub incoming_request_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(feature = "ffi", derive(uniffi::Record))]
pub struct LookupResponse {
    pub found: bool,
    pub user: Option<LookupUser>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(feature = "ffi", derive(uniffi::Record))]
pub struct ConversationMember {
    pub id: String,
    pub handle: String,
    pub role: String,
    #[serde(rename = "wrappedKey")]
    pub wrapped_key: String,
    pub online: bool,
    #[serde(rename = "lastSeenAt", default)]
    pub last_seen_at: Option<String>,
    #[serde(rename = "lastReadAt", default)]
    pub last_read_at: Option<String>,
    #[serde(rename = "avatarMediaId")]
    pub avatar_media_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(feature = "ffi", derive(uniffi::Record))]
pub struct ReactionCipher {
    #[serde(rename = "userId")]
    pub user_id: String,
    pub ciphertext: String,
    pub nonce: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(feature = "ffi", derive(uniffi::Record))]
pub struct LastMessageCipher {
    pub id: String,
    #[serde(rename = "senderId")]
    pub sender_id: Option<String>,
    pub ciphertext: Option<String>,
    pub nonce: Option<String>,
    #[serde(rename = "createdAt")]
    pub created_at: String,
    pub deleted: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(feature = "ffi", derive(uniffi::Record))]
pub struct RawConversation {
    pub id: String,
    #[serde(rename = "type")]
    pub conv_type: String,
    #[serde(rename = "createdAt")]
    pub created_at: String,
    pub role: String,
    #[serde(rename = "wrappedKey")]
    pub wrapped_key: String,
    #[serde(rename = "lastReadAt")]
    pub last_read_at: Option<String>,
    #[serde(rename = "disappearSeconds", default)]
    pub disappear_seconds: u32,
    #[serde(rename = "pinnedMessageId", default)]
    pub pinned_message_id: Option<String>,
    #[serde(rename = "myReadReceiptsEnabled", default = "default_true_flag")]
    pub my_read_receipts_enabled: bool,
    #[serde(rename = "myTypingVisible", default = "default_true_flag")]
    pub my_typing_visible: bool,
    #[serde(rename = "myWallpaperMediaId", default)]
    pub my_wallpaper_media_id: Option<String>,
    pub meta: Option<CipherEnvelope>,
    pub members: Vec<ConversationMember>,
    #[serde(rename = "lastMessage")]
    pub last_message: Option<LastMessageCipher>,
    pub unread: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(feature = "ffi", derive(uniffi::Record))]
pub struct RawMessage {
    pub id: String,
    #[serde(rename = "senderId")]
    pub sender_id: Option<String>,
    #[serde(rename = "replyToId")]
    pub reply_to_id: Option<String>,
    pub ciphertext: Option<String>,
    pub nonce: Option<String>,
    #[serde(rename = "createdAt")]
    pub created_at: String,
    #[serde(rename = "deliveredAt", default)]
    pub delivered_at: Option<String>,
    #[serde(rename = "editedAt")]
    pub edited_at: Option<String>,
    #[serde(default)]
    pub forwarded: bool,
    #[serde(rename = "expiresAt", default)]
    pub expires_at: Option<String>,
    pub deleted: bool,
    #[serde(default)]
    pub reactions: Vec<ReactionCipher>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(feature = "ffi", derive(uniffi::Record))]
pub struct MessagesPage {
    pub messages: Vec<RawMessage>,
    #[serde(rename = "nextPageToken")]
    pub next_page_token: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(feature = "ffi", derive(uniffi::Record))]
pub struct MomentCommentCipher {
    pub id: String,
    #[serde(rename = "authorId")]
    pub author_id: String,
    #[serde(rename = "authorHandle")]
    pub author_handle: String,
    pub ciphertext: String,
    pub nonce: String,
    #[serde(rename = "createdAt")]
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(feature = "ffi", derive(uniffi::Record))]
pub struct MomentWarmCipher {
    #[serde(rename = "userId")]
    pub user_id: String,
    pub handle: String,
    pub ciphertext: String,
    pub nonce: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(feature = "ffi", derive(uniffi::Record))]
pub struct RawMoment {
    pub id: String,
    #[serde(rename = "authorId")]
    pub author_id: String,
    #[serde(rename = "authorHandle")]
    pub author_handle: String,
    #[serde(rename = "authorPubBox")]
    pub author_pub_box: String,
    #[serde(rename = "authorAvatarMediaId")]
    pub author_avatar_media_id: Option<String>,
    pub kind: String,
    #[serde(rename = "crewId")]
    pub crew_id: Option<String>,
    pub ciphertext: String,
    pub nonce: String,
    #[serde(rename = "createdAt")]
    pub created_at: String,
    #[serde(rename = "deliveredAt", default)]
    pub delivered_at: Option<String>,
    #[serde(rename = "editedAt")]
    pub edited_at: Option<String>,
    #[serde(rename = "archivedAt")]
    pub archived_at: Option<String>,
    #[serde(rename = "expiresAt")]
    pub expires_at: Option<String>,
    #[serde(rename = "wrappedKey")]
    pub wrapped_key: String,
    #[serde(rename = "mediaIds", default)]
    pub media_ids: Vec<String>,
    #[serde(default)]
    pub comments: Vec<MomentCommentCipher>,
    #[serde(rename = "warmedByMe", default)]
    pub warmed_by_me: bool,
    #[serde(default)]
    pub warms: Vec<MomentWarmCipher>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(feature = "ffi", derive(uniffi::Record))]
pub struct MomentsPage {
    pub items: Vec<RawMoment>,
    #[serde(rename = "nextPageToken")]
    pub next_page_token: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(feature = "ffi", derive(uniffi::Record))]
pub struct PlanRsvpCipher {
    #[serde(rename = "userId")]
    pub user_id: String,
    pub ciphertext: String,
    pub nonce: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(feature = "ffi", derive(uniffi::Record))]
pub struct RawPlan {
    pub id: String,
    #[serde(rename = "conversationId")]
    pub conversation_id: String,
    #[serde(rename = "createdBy")]
    pub created_by: Option<String>,
    #[serde(rename = "messageId")]
    pub message_id: Option<String>,
    pub ciphertext: String,
    pub nonce: String,
    #[serde(rename = "createdAt")]
    pub created_at: String,
    #[serde(rename = "updatedAt")]
    pub updated_at: String,
    #[serde(default)]
    pub rsvps: Vec<PlanRsvpCipher>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(feature = "ffi", derive(uniffi::Record))]
pub struct NotificationItem {
    pub id: String,
    #[serde(rename = "type")]
    pub kind: String,
    #[serde(rename = "actorId")]
    pub actor_id: Option<String>,
    #[serde(rename = "actorHandle")]
    pub actor_handle: Option<String>,
    #[serde(rename = "entityId")]
    pub entity_id: Option<String>,
    #[serde(rename = "createdAt")]
    pub created_at: String,
    #[serde(rename = "readAt")]
    pub read_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(feature = "ffi", derive(uniffi::Record))]
pub struct SessionItem {
    pub id: String,
    #[serde(rename = "createdAt")]
    pub created_at: String,
    #[serde(rename = "lastSeenAt")]
    pub last_seen_at: String,
    #[serde(rename = "expiresAt")]
    pub expires_at: String,
    #[serde(default)]
    pub ip: Option<String>,
    #[serde(rename = "userAgent")]
    pub user_agent: String,
    pub current: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(feature = "ffi", derive(uniffi::Record))]
pub struct ReleaseAsset {
    pub name: String,
    pub url: String,
    pub size: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(feature = "ffi", derive(uniffi::Record))]
pub struct ReleaseAssets {
    pub windows: Option<ReleaseAsset>,
    pub macos: Option<ReleaseAsset>,
    #[serde(rename = "macosZip")]
    pub macos_zip: Option<ReleaseAsset>,
    #[serde(rename = "linuxDeb")]
    pub linux_deb: Option<ReleaseAsset>,
    #[serde(rename = "linuxRpm")]
    pub linux_rpm: Option<ReleaseAsset>,
    #[serde(rename = "linuxTar", default)]
    pub linux_tar: Option<ReleaseAsset>,
    #[serde(rename = "linuxAppImage")]
    pub linux_app_image: Option<ReleaseAsset>,
    pub android: Option<ReleaseAsset>,
    pub ios: Option<ReleaseAsset>,
    #[serde(rename = "iosSim")]
    pub ios_sim: Option<ReleaseAsset>,
    #[serde(rename = "sha256sums", default)]
    pub sha256sums: Option<ReleaseAsset>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(feature = "ffi", derive(uniffi::Record))]
pub struct UpdateInfo {
    pub version: Option<String>,
    pub name: Option<String>,
    pub url: Option<String>,
    pub notes: Option<String>,
    #[serde(rename = "publishedAt")]
    pub published_at: Option<String>,
    pub repo: Option<String>,
    pub error: Option<String>,
    #[serde(rename = "privateRepo")]
    pub private_repo: Option<bool>,
    pub assets: Option<ReleaseAssets>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(feature = "ffi", derive(uniffi::Record))]
pub struct DecryptedChatPayload {
    pub kind: String,
    pub text: String,
    pub media_id: Option<String>,
    pub media_name: Option<String>,
    pub media_mime: Option<String>,
    pub media_kind: Option<String>,
    pub media_size: Option<u64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(feature = "ffi", derive(uniffi::Record))]
pub struct DecryptedCrewMeta {
    pub name: String,
    #[serde(default)]
    pub note: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(feature = "ffi", derive(uniffi::Record))]
pub struct DecryptedPlan {
    pub title: String,
    #[serde(rename = "startsAt")]
    pub starts_at: String,
    #[serde(default)]
    pub location: String,
    #[serde(default)]
    pub notes: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(feature = "ffi", derive(uniffi::Record))]
pub struct MomentAttachment {
    pub id: String,
    pub name: String,
    pub mime: String,
    pub size: u64,
    pub kind: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(feature = "ffi", derive(uniffi::Record))]
pub struct DecryptedMomentContent {
    #[serde(default)]
    pub text: String,
    #[serde(default)]
    pub attachments: Vec<MomentAttachment>,
    pub audience: Option<String>,
    #[serde(rename = "crewId")]
    pub crew_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(feature = "ffi", derive(uniffi::Record))]
pub struct KeyRecipient {
    #[serde(rename = "userId")]
    pub user_id: String,
    #[serde(rename = "wrappedKey")]
    pub wrapped_key: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(feature = "ffi", derive(uniffi::Record))]
pub struct SecurityEventItem {
    pub id: String,
    #[serde(rename = "type")]
    pub kind: String,
    #[serde(default)]
    pub ip: Option<String>,
    #[serde(rename = "userAgent")]
    pub user_agent: String,
    #[serde(rename = "createdAt")]
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(feature = "ffi", derive(uniffi::Record))]
pub struct BlockedUser {
    pub id: String,
    pub handle: String,
    #[serde(rename = "createdAt")]
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(feature = "ffi", derive(uniffi::Record))]
pub struct CrewInviteItem {
    pub id: String,
    #[serde(rename = "maxUses")]
    pub max_uses: u32,
    pub uses: u32,
    #[serde(rename = "expiresAt")]
    pub expires_at: String,
    #[serde(rename = "createdAt")]
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(feature = "ffi", derive(uniffi::Record))]
pub struct CrewInviteCreated {
    pub id: String,
    pub token: String,
    #[serde(rename = "maxUses")]
    pub max_uses: u32,
    #[serde(rename = "expiresAt")]
    pub expires_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(feature = "ffi", derive(uniffi::Record))]
pub struct CrewInvitePreview {
    pub id: String,
    #[serde(rename = "conversationId")]
    pub conversation_id: String,
    #[serde(rename = "wrappedKeyBlob")]
    pub wrapped_key_blob: String,
    pub meta: Option<CipherEnvelope>,
    #[serde(rename = "memberCount")]
    pub member_count: u32,
    #[serde(rename = "expiresAt")]
    pub expires_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(feature = "ffi", derive(uniffi::Record))]
pub struct EmailStatus {
    pub configured: bool,
    pub provider: String,
    #[serde(rename = "verifiedEmail")]
    pub verified_email: Option<String>,
    #[serde(rename = "verifiedAt")]
    pub verified_at: Option<String>,
    #[serde(rename = "resetCooldownUntil")]
    pub reset_cooldown_until: Option<String>,
    #[serde(rename = "pendingEmail")]
    pub pending_email: Option<String>,
    #[serde(rename = "pendingExpiresAt")]
    pub pending_expires_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(feature = "ffi", derive(uniffi::Record))]
pub struct HandleAvailability {
    pub available: bool,
    pub reason: Option<String>,
}

fn default_true_flag() -> bool {
    true
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(feature = "ffi", derive(uniffi::Record))]
pub struct StickerItem {
    pub id: String,
    #[serde(rename = "mediaId")]
    pub media_id: String,
    pub label: String,
    pub pack: String,
    #[serde(rename = "createdAt")]
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(feature = "ffi", derive(uniffi::Record))]
pub struct QrStartResponse {
    #[serde(rename = "requestId")]
    pub request_id: String,
    pub code: String,
    #[serde(rename = "pollToken")]
    pub poll_token: String,
    #[serde(rename = "pubBox")]
    pub pub_box: String,
    #[serde(rename = "expiresAt")]
    pub expires_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(feature = "ffi", derive(uniffi::Record))]
pub struct QrStatusResponse {
    pub status: String,
    pub token: Option<String>,
    pub user: Option<SessionUser>,
    #[serde(rename = "sealedKeyring")]
    pub sealed_keyring: Option<String>,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn raw_friend_deserializes_with_and_without_last_seen() {
        let legacy = r#"{
            "id": "u1",
            "handle": "mira",
            "pubBox": "b",
            "pubSign": "s",
            "innerCircle": false,
            "online": true,
            "avatarMediaId": null,
            "wrappedKey": null,
            "profile": null,
            "needsMyKey": false
        }"#;
        let parsed_legacy: RawFriend = serde_json::from_str(legacy).unwrap();
        assert_eq!(parsed_legacy.last_seen_at, None);

        let modern = r#"{
            "id": "u1",
            "handle": "mira",
            "pubBox": "b",
            "pubSign": "s",
            "innerCircle": true,
            "online": false,
            "lastSeenAt": "2026-12-25T07:30:00.000Z",
            "avatarMediaId": null,
            "wrappedKey": null,
            "profile": null,
            "needsMyKey": false
        }"#;
        let parsed_modern: RawFriend = serde_json::from_str(modern).unwrap();
        assert_eq!(
            parsed_modern.last_seen_at.as_deref(),
            Some("2026-12-25T07:30:00.000Z")
        );
    }

    #[test]
    fn conversation_member_deserializes_with_optional_presence_and_read() {
        let legacy = r#"{
            "id": "u1",
            "handle": "mira",
            "role": "member",
            "wrappedKey": "wk",
            "online": false,
            "avatarMediaId": null
        }"#;
        let parsed_legacy: ConversationMember = serde_json::from_str(legacy).unwrap();
        assert_eq!(parsed_legacy.last_seen_at, None);
        assert_eq!(parsed_legacy.last_read_at, None);

        let modern = r#"{
            "id": "u1",
            "handle": "mira",
            "role": "member",
            "wrappedKey": "wk",
            "online": true,
            "lastSeenAt": "2026-12-25T07:30:00.000Z",
            "lastReadAt": "2026-12-25T07:45:00.000Z",
            "avatarMediaId": null
        }"#;
        let parsed_modern: ConversationMember = serde_json::from_str(modern).unwrap();
        assert_eq!(
            parsed_modern.last_seen_at.as_deref(),
            Some("2026-12-25T07:30:00.000Z")
        );
        assert_eq!(
            parsed_modern.last_read_at.as_deref(),
            Some("2026-12-25T07:45:00.000Z")
        );
    }

    #[test]
    fn session_and_security_event_allow_null_ip() {
        let session_json = r#"{
            "id": "s1",
            "createdAt": "2026-12-25T10:00:00.000Z",
            "lastSeenAt": "2026-12-25T10:05:00.000Z",
            "expiresAt": "2027-01-24T10:00:00.000Z",
            "ip": null,
            "userAgent": "Vesten/0.6.0",
            "current": true
        }"#;
        let session: SessionItem = serde_json::from_str(session_json).unwrap();
        assert_eq!(session.ip, None);

        let event_json = r#"{
            "id": "e1",
            "type": "login",
            "userAgent": "Vesten/0.6.0",
            "createdAt": "2026-12-25T10:00:00.000Z"
        }"#;
        let event: SecurityEventItem = serde_json::from_str(event_json).unwrap();
        assert_eq!(event.ip, None);
    }
}

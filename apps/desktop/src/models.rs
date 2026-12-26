use iced::widget::image as iced_image;
use serde::{Deserialize, Serialize};
use vesten_core::types::{
    BlockedUser, CrewInviteItem, CrewInvitePreview, EmailStatus, FriendRequestItem,
    NotificationItem, UpdateInfo, UserSettings,
};

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Route {
    Home,
    Friends,
    Create,
    Plans,
    Profile,
    UserProfile(String),
    Chats,
    Thread(String),
    ChatInfo(String),
    CrewInfo(String),
    CreateCrew,
    JoinInvite,
    CreatePlan(String),
    EditPlan(String),
    Settings,
    Activity,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ProfileTab {
    Posts,
    Archived,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FriendVm {
    pub id: String,
    pub handle: String,
    pub display_name: String,
    pub bio: String,
    pub status: String,
    pub pub_box: String,
    pub pub_sign: String,
    pub inner_circle: bool,
    pub online: bool,
    pub last_seen_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ConvMemberVm {
    pub id: String,
    pub handle: String,
    pub role: String,
    pub online: bool,
    pub last_seen_at: Option<String>,
    pub last_read_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ConversationVm {
    pub id: String,
    pub conv_type: String,
    pub role: String,
    pub key_b64: String,
    pub title: String,
    pub note: String,
    pub subtitle: String,
    pub preview: String,
    pub unread: u32,
    pub online: bool,
    pub last_seen_at: Option<String>,
    pub other_user_id: Option<String>,
    #[serde(default)]
    pub disappear_seconds: u32,
    #[serde(default)]
    pub pinned_message_id: Option<String>,
    #[serde(default = "default_true_model")]
    pub my_read_receipts_enabled: bool,
    #[serde(default = "default_true_model")]
    pub my_typing_visible: bool,
    #[serde(default)]
    pub my_wallpaper_media_id: Option<String>,
    pub members: Vec<ConvMemberVm>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ReactionVm {
    pub user_id: String,
    pub emoji: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MessageVm {
    pub id: String,
    pub sender_id: Option<String>,
    pub sender_handle: String,
    pub reply_to_id: Option<String>,
    pub mine: bool,
    pub kind: String,
    pub text: String,
    pub created_at: String,
    #[serde(default)]
    pub delivered_at: Option<String>,
    pub media_id: Option<String>,
    pub media_name: Option<String>,
    pub media_kind: Option<String>,
    #[serde(default)]
    pub media_size: Option<u64>,
    pub edited: bool,
    pub deleted: bool,
    pub pending: bool,
    pub failed: bool,
    #[serde(default)]
    pub forwarded: bool,
    pub reactions: Vec<ReactionVm>,
}

fn default_true_model() -> bool {
    true
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CommentVm {
    pub id: String,
    pub author_id: String,
    pub author_handle: String,
    pub text: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WarmVm {
    pub handle: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MomentAttVm {
    pub id: String,
    pub name: String,
    pub mime: String,
    pub kind: String,
    pub size: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MomentVm {
    pub id: String,
    pub author_id: String,
    pub author_handle: String,
    pub kind: String,
    pub crew_id: Option<String>,
    pub audience: String,
    pub text: String,
    pub created_at: String,
    pub expires_at: Option<String>,
    pub edited: bool,
    pub post_key_b64: String,
    pub warmed_by_me: bool,
    pub attachments: Vec<MomentAttVm>,
    pub warms: Vec<WarmVm>,
    pub comments: Vec<CommentVm>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PlanVm {
    pub id: String,
    pub conv_title: String,
    pub conv_key_b64: String,
    pub title: String,
    pub starts_at: String,
    pub location: String,
    pub notes: String,
    pub going_count: usize,
    pub maybe_count: usize,
    pub my_rsvp: Option<String>,
}

#[derive(Debug, Clone)]
pub struct PendingFile {
    pub name: String,
    pub mime: String,
    pub kind: String,
    pub bytes: Vec<u8>,
}

#[derive(Debug, Clone)]
pub struct ThreadLoadResult {
    pub messages: Vec<MessageVm>,
    pub next_token: Option<String>,
    pub media: Vec<(String, Vec<u8>)>,
    pub marked_read_at: Option<String>,
}

#[derive(Debug, Clone)]
pub struct SessionVm {
    pub id: String,
    pub user_agent: String,
    pub current: bool,
}

#[derive(Debug, Clone)]
pub struct SecurityEventVm {
    pub kind: String,
}

#[derive(Debug, Clone, Default)]
pub struct SecuritySnapshot {
    pub sessions: Vec<SessionVm>,
    pub events: Vec<SecurityEventVm>,
    pub email: Option<EmailStatus>,
    pub blocks: Vec<BlockedUser>,
}

#[derive(Debug, Clone, Default)]
pub struct Snapshot {
    pub user_id: String,
    pub handle: String,
    pub handle_change_allowed_at: Option<String>,
    pub display_name: String,
    pub bio: String,
    pub status: String,
    pub settings: Option<UserSettings>,
    pub step_up: bool,
    pub friends: Vec<FriendVm>,
    pub incoming: Vec<FriendRequestItem>,
    pub outgoing: Vec<FriendRequestItem>,
    pub conversations: Vec<ConversationVm>,
    pub moments: Vec<MomentVm>,
    pub moments_next_token: Option<String>,
    pub plans: Vec<PlanVm>,
    pub notifications: Vec<NotificationItem>,
    pub unread_notifications: u32,
    pub avatars: Vec<(String, Vec<u8>)>,
    pub media: Vec<(String, Vec<u8>)>,
}

#[derive(Debug, Clone)]
pub enum InvitePreviewState {
    Loaded {
        preview: CrewInvitePreview,
        name: String,
        token: String,
        secret: String,
    },
}

pub fn try_decode_handle(bytes: &[u8]) -> Option<iced_image::Handle> {
    if bytes.is_empty() {
        return None;
    }
    let decoded = image::load_from_memory(bytes).ok()?;
    let sized = if decoded.width() > 1600 || decoded.height() > 1600 {
        decoded.resize(1600, 1600, image::imageops::FilterType::Triangle)
    } else {
        decoded
    };
    let rgba = sized.into_rgba8();
    let (w, h) = rgba.dimensions();
    if w == 0 || h == 0 {
        return None;
    }
    Some(iced_image::Handle::from_rgba(w, h, rgba.into_raw()))
}

pub fn decode_handle(bytes: &[u8]) -> iced_image::Handle {
    try_decode_handle(bytes).unwrap_or_else(|| iced_image::Handle::from_bytes(bytes.to_vec()))
}

pub fn compress_image_if_needed(bytes: Vec<u8>, mime: String) -> (Vec<u8>, String) {
    if mime.eq_ignore_ascii_case("image/gif") || bytes.len() <= 450 * 1024 {
        return (bytes, mime);
    }
    let Ok(decoded) = image::load_from_memory(&bytes) else {
        return (bytes, mime);
    };
    let sized = if decoded.width() > 1600 || decoded.height() > 1600 {
        decoded.resize(1600, 1600, image::imageops::FilterType::Triangle)
    } else {
        decoded
    };
    let rgb = sized.into_rgb8();
    let mut out = Vec::new();
    let mut encoder = image::codecs::jpeg::JpegEncoder::new_with_quality(&mut out, 82);
    if encoder.encode_image(&rgb).is_ok() && !out.is_empty() && out.len() < bytes.len() {
        return (out, "image/jpeg".to_string());
    }
    (bytes, mime)
}

pub type OptUpdate = Result<Option<UpdateInfo>, String>;
pub type InvitesRes = Result<Vec<CrewInviteItem>, String>;

#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod ambient;
mod autostart;
mod chat_cache;
mod i18n;
mod icons;
mod media_cache;
mod models;
mod ops;
mod sticker_maker;
mod store;
mod theme;
mod theme_studio;
mod time_util;
mod tray;
mod updater;
mod voice_recorder;

use iced::border::Radius;
use iced::widget::{
    button, checkbox, column, container, image as iced_image, pick_list, row, scrollable, stack,
    text, text_input, toggler, Space,
};
use iced::{Alignment, Background, Border, Color, Element, Length, Size, Subscription, Task, Theme};
use std::cmp::Ordering;
use std::collections::{HashMap, HashSet};
use std::time::Duration;
use vesten_core::api::{ApiClient, DEFAULT_ORIGIN};
use vesten_core::crypto::{
    compute_safety_number, create_conversation_key, create_key_ring, derive_master, encrypt_blob,
    encrypt_profile, generate_id, generate_recovery_kit, hash_recovery_code, new_salt,
    recover_key_ring, unwrap_crew_invite_key, unwrap_key_ring, wrap_crew_invite_key, wrap_key_for,
    wrap_key_ring, ProfileData,
};
use vesten_core::helpers::{
    build_plan_ics, decrypt_crew_meta, encrypt_comment_text, encrypt_crew_meta,
    encrypt_media_message, encrypt_moment_content, encrypt_plan, encrypt_reaction, encrypt_rsvp,
    encrypt_text_message, encrypt_warm_emoji,
};
use vesten_core::types::{
    DecryptedCrewMeta, DecryptedMomentContent, DecryptedPlan, KeyRecipient, MomentAttachment,
    UpdateInfo,
};

use ambient::AmbientScene;
use i18n::{tr, Language, TextKey};
use icons::Icon;
use models::{
    compress_image_if_needed, decode_handle, try_decode_handle, ConversationVm, FriendVm,
    InvitePreviewState, InvitesRes, MessageVm, MomentVm, OptUpdate, PendingFile, PlanVm,
    ProfileTab, Route, SecuritySnapshot, Snapshot, ThreadLoadResult,
};
use updater::DESKTOP_VERSION;

const MARK_PNG: &[u8] = include_bytes!("../assets/mark.png");
const ICON_256_PNG: &[u8] = include_bytes!("../assets/icon-256.png");

pub fn main() -> iced::Result {
    if updater::maybe_run_windows_update_helper() {
        return Ok(());
    }
    register_windows_aumid();
    let icon = load_window_icon();
    iced::application(VestenDesktop::new, VestenDesktop::update, VestenDesktop::view)
        .title(VestenDesktop::title)
        .theme(VestenDesktop::theme)
        .subscription(VestenDesktop::subscription)
        .exit_on_close_request(false)
        .window(iced::window::Settings {
            size: Size::new(1280.0, 820.0),
            min_size: Some(Size::new(980.0, 640.0)),
            icon,
            ..Default::default()
        })
        .run()
}

fn load_window_icon() -> Option<iced::window::Icon> {
    let img = image::load_from_memory(ICON_256_PNG).ok()?.to_rgba8();
    let (w, h) = img.dimensions();
    iced::window::icon::from_rgba(img.into_raw(), w, h).ok()
}

fn normalize_http_url(raw: &str) -> Option<String> {
    let trimmed = raw
        .trim()
        .trim_end_matches(|c: char| matches!(c, '.' | ',' | '!' | '?' | ')' | ']' | ';'));
    let lower = trimmed.to_ascii_lowercase();
    if lower.starts_with("https://") || lower.starts_with("http://") {
        Some(trimmed.to_string())
    } else if lower.starts_with("www.") {
        Some(format!("https://{trimmed}"))
    } else {
        None
    }
}

fn extract_message_urls(text: &str) -> Vec<String> {
    let mut seen = HashSet::new();
    let mut out = Vec::new();
    for word in text.split_whitespace() {
        if let Some(url) = normalize_http_url(word) {
            if seen.insert(url.clone()) {
                out.push(url);
                if out.len() >= 3 {
                    break;
                }
            }
        }
    }
    out
}

fn is_executable_filename(name: &str) -> bool {
    let ext = std::path::Path::new(name)
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.to_ascii_lowercase())
        .unwrap_or_default();
    matches!(
        ext.as_str(),
        "exe" | "msi" | "bat" | "cmd" | "ps1" | "com" | "scr" | "sh" | "appimage" | "dmg" | "pkg" | "deb" | "rpm"
    )
}

fn format_file_bytes(bytes: u64) -> String {
    if bytes < 1024 {
        format!("{bytes} B")
    } else if bytes < 1024 * 1024 {
        format!("{:.1} KB", bytes as f64 / 1024.0)
    } else {
        format!("{:.1} MB", bytes as f64 / (1024.0 * 1024.0))
    }
}

fn message_preview_snippet(msg: &MessageVm) -> String {
    let trimmed = msg.text.trim();
    if !trimmed.is_empty() {
        return trimmed.to_string();
    }
    if msg.media_id.is_some() {
        return match msg.media_kind.as_deref() {
            Some("image") => "Photo".to_string(),
            Some("video") => "Video".to_string(),
            Some("voice") | Some("audio") => "Voice note".to_string(),
            Some("sticker") => "Sticker".to_string(),
            _ => msg.media_name.clone().unwrap_or_else(|| "File".to_string()),
        };
    }
    "Message".to_string()
}

#[derive(Debug, Clone)]
enum Message {
    AuthTab(usize),
    AuthHandle(String),
    AuthDisplayName(String),
    AuthPassword(String),
    RecoverCode(String),
    RecoverNewPassword(String),
    RecoverEmail(String),
    SubmitAuth,
    SubmitRecoverStart,
    SubmitRecoverComplete,
    SubmitEmailReset,
    RecoverStarted(Result<(String, String, String), String>),
    HandleAvail(Result<(bool, Option<String>), String>),
    AuthDone(Result<(store::SessionMeta, Vec<String>, Option<String>), String>),
    DismissCodes,
    SignOut,
    Navigate(Route),
    OpenUserProfile(String),
    CloseUserProfile,
    OpenEmberViewer(String),
    CloseEmberViewer,
    OpenImageViewer(String),
    CloseImageViewer,
    OpenEmberComposer,
    CloseEmberComposer,
    ToggleCrewDrawer,
    SetProfileTab(ProfileTab),
    SetLanguage(Language),
    ThemeStudio(theme_studio::StudioMsg),
    Refresh,
    Refreshed(Result<Snapshot, String>),
    MoreMomentsLoaded(Result<(Vec<MomentVm>, Option<String>, Vec<(String, Vec<u8>)>), String>),
    LoadMoreMoments,
    ArchivedLoaded(Result<(Vec<MomentVm>, Vec<(String, Vec<u8>)>), String>),
    SecurityLoaded(Result<SecuritySnapshot, String>),
    OpenThreadDone(String, bool, Result<ThreadLoadResult, String>),
    LoadOlderMessages(String),
    DraftMessage(String),
    SearchChats(String),
    SearchMessages(String),
    SetReplyTo(Option<MessageVm>),
    StartEditMessage(MessageVm),
    CancelEditMessage,
    EditMessageDraft(String),
    SubmitEditMessage,
    DeleteMessage(String),
    ToggleReaction(MessageVm, String),
    PickChatAttachment,
    PickChatImage,
    PickChatVideo,
    StartVoiceRecording,
    StopAndSendVoiceRecording,
    CancelVoiceRecording,
    ChatAttachmentPicked(Option<PendingFile>),
    SendMessage,
    SendDone(String, String, Result<MessageVm, String>),
    MutationDone(String, Result<(), String>),
    TypingDone,
    PasteImageRequested,
    FriendHandleInput(String),
    AddFriend,
    ActionDone(Result<String, String>),
    AcceptRequest(String),
    DeclineRequest(String),
    ToggleInner(String, bool),
    RemoveFriend(String),
    BlockUser(String),
    UnblockUser(String),
    ShowSafety(FriendVm),
    CloseSafety,
    StartDm(FriendVm),
    DmOpened(Result<String, String>),
    CrewName(String),
    CrewNote(String),
    ToggleCrewFriend(String, bool),
    SubmitCreateCrew,
    CrewMetaSave(String),
    AddCrewMember(String, FriendVm),
    RemoveCrewMember(String, String),
    TransferCrewOwner(String, String),
    LeaveCrew(String),
    CreateInvite(String),
    InviteCreated(Result<String, String>),
    InvitesLoaded(InvitesRes),
    RevokeInvite(String, String),
    InviteLinkInput(String),
    PreviewInvite,
    InvitePreviewed(Result<InvitePreviewState, String>),
    JoinInvite,
    PostKind(String),
    PostAudience(String),
    PostCrewId(String),
    PostTtl(u32),
    PostDraft(String),
    PickPostPhotos,
    PostPhotosPicked(Vec<PendingFile>),
    ClearPostPhotos,
    SubmitPost,
    EmberCaption(String),
    EmberAudience(String),
    EmberCrewId(String),
    EmberTtl(u32),
    PickEmberPhoto,
    EmberPhotoPicked(Option<PendingFile>),
    ClearEmberPhoto,
    SubmitEmber,
    StartEditMoment(MomentVm),
    EditMomentDraft(String),
    CancelEditMoment,
    SubmitEditMoment,
    ArchiveMoment(String, bool),
    DeleteMoment(String),
    DeleteComment(String, String),
    ToggleWarm(MomentVm),
    CommentToggle(String),
    CommentDraft(String),
    SubmitComment(MomentVm),
    PlanTitle(String),
    PlanDate(String),
    PlanTime(String),
    PlanLocation(String),
    PlanNotes(String),
    SubmitPlan(String),
    SubmitEditPlan(String),
    ExportPlanIcs(PlanVm),
    RsvpPlan(PlanVm, String),
    EditName(String),
    EditBio(String),
    EditStatus(String),
    SaveProfile,
    PickAvatar,
    AvatarPicked(Option<Vec<u8>>),
    RemoveAvatar,
    HandleDraft(String),
    SaveHandle,
    ToggleDiscoverable(bool),
    TogglePresence(bool),
    ToggleTyping(bool),
    ToggleKeepInBackground(bool),
    SetRefreshSecs(u64),
    SetChatThemePreset(String, Option<String>, Option<String>, Option<String>),
    SetChatThemeRadius(String, f32),
    SetChatThemeFontSize(String, u32),
    ResetChatTheme(String),
    ReportUser(String, String),
    WindowCloseRequested(iced::window::Id),
    TrayTick,
    StepUpPass(String),
    SubmitStepUp,
    NewPassDraft(String),
    SubmitChangePass,
    SubmitRegenCodes,
    CodesRegenerated(Result<Vec<String>, String>),
    EmailDraft(String),
    EmailCodeDraft(String),
    SubmitAddEmail,
    EmailAdded(Result<String, String>),
    SubmitVerifyEmail,
    EmailVerified(Result<String, String>),
    SubmitRemoveEmail,
    RevokeSession(String),
    RevokeOthers,
    ExportData,
    DeleteConfirmDraft(String),
    SubmitDeleteAccount,
    MarkAllRead,
    PinInput(String),
    UnlockPin,
    PinDraft(String),
    SavePin,
    RemovePin,
    CheckUpdate,
    UpdateChecked(OptUpdate),
    InstallUpdate,
    UpdateDownloaded(Result<(String, bool), String>),
    DismissBanner,
    DismissSignedOut,
    ToggleAutostart(bool),
    SwitchAccount(String),
    RemoveSavedAccount(String),
    OpenUrl(String),
    CopyText(String, String),
    OpenMediaExternal(String, String, String),
    SaveImage(String, String, String),
    SaveFile(String, String, String),
    RetryMessage(String, MessageVm),
    PickAndSendSticker(String),
    SetDisappearTimer(String, u32),
    TogglePinMessage(String, Option<String>),
    ToggleChatReadReceipts(String, bool),
    ToggleChatTypingVisible(String, bool),
    StartForwardMessage(Option<MessageVm>),
    ForwardMessageTo(String, MessageVm),
    StartQrLogin,
    QrLoginStarted(Result<vesten_core::types::QrStartResponse, String>),
    QrLoginPolled(Result<vesten_core::types::QrStatusResponse, String>),
    Tick,
}

struct VestenDesktop {
    origin: String,
    lang: Language,
    active_theme_id: String,
    custom_themes: Vec<theme::ThemeSpec>,
    studio: theme_studio::StudioState,
    mark_handle: iced_image::Handle,
    session: Option<store::SessionMeta>,
    route: Route,
    prev_route: Route,
    active_ember_id: Option<String>,
    viewing_image_id: Option<String>,
    ember_composer_open: bool,
    ember_caption: String,
    ember_audience: String,
    ember_crew_id: Option<String>,
    ember_ttl: u32,
    ember_photo: Option<PendingFile>,
    ember_preview_handle: Option<iced_image::Handle>,
    crew_drawer_open: bool,
    profile_tab: ProfileTab,
    auth_tab: usize,
    auth_handle: String,
    auth_name: String,
    auth_password: String,
    handle_avail: Option<(bool, Option<String>)>,
    recover_code: String,
    recover_new_pass: String,
    recover_email: String,
    recover_token: Option<String>,
    recover_backup: Option<String>,
    recover_handle: String,
    busy: bool,
    error: Option<String>,
    notice: Option<String>,
    recovery_codes: Vec<String>,
    snap: Snapshot,
    security: SecuritySnapshot,
    archived_moments: Vec<MomentVm>,
    avatar_handles: HashMap<String, iced_image::Handle>,
    media_handles: HashMap<String, iced_image::Handle>,
    media_bytes: HashMap<String, Vec<u8>>,
    media_failed: HashSet<String>,
    media_uploading: usize,
    is_offline: bool,
    outbox: Vec<chat_cache::OutboxItem>,
    flushing_outbox: bool,
    voice_recorder: voice_recorder::VoiceRecorder,
    voice_started: Option<std::time::Instant>,
    active_thread_id: Option<String>,
    msg_cache: HashMap<String, Vec<MessageVm>>,
    messages: Vec<MessageVm>,
    messages_next_token: Option<String>,
    draft_message: String,
    last_typing_sent: Option<std::time::Instant>,
    search_chats: String,
    search_messages: String,
    reply_target: Option<MessageVm>,
    edit_msg_id: Option<String>,
    edit_msg_draft: String,
    friend_input: String,
    safety_peer: Option<(String, Vec<String>)>,
    crew_name: String,
    crew_note: String,
    crew_selected: Vec<String>,
    crew_invites: Vec<vesten_core::types::CrewInviteItem>,
    latest_invite_link: Option<String>,
    invite_input: String,
    invite_preview: Option<InvitePreviewState>,
    post_kind: String,
    post_audience: String,
    post_crew_id: Option<String>,
    post_ttl: u32,
    post_draft: String,
    post_photos: Vec<PendingFile>,
    post_preview_handles: Vec<iced_image::Handle>,
    edit_moment_target: Option<MomentVm>,
    edit_moment_draft: String,
    comment_target: Option<String>,
    comment_draft: String,
    plan_title: String,
    plan_date: String,
    plan_time: String,
    plan_location: String,
    plan_notes: String,
    edit_name: String,
    edit_bio: String,
    edit_status: String,
    handle_draft: String,
    step_up_pass: String,
    new_pass_draft: String,
    email_draft: String,
    email_code_draft: String,
    email_busy: bool,
    email_error: Option<String>,
    email_notice: Option<String>,
    delete_confirm: String,
    update_info: Option<UpdateInfo>,
    update_downloading: bool,
    last_unread_chat: Option<u32>,
    last_unread_notif: Option<u32>,
    pin_enabled: bool,
    pin_locked: bool,
    signed_out_notice: Option<String>,
    pin_input: String,
    pin_draft: String,
    pin_error: Option<String>,
    keep_in_background: bool,
    refresh_secs: u64,
    is_syncing: bool,
    autostart_enabled: bool,
    saved_accounts: Vec<store::SavedAccount>,
    qr_code_text: Option<String>,
    qr_poll_token: Option<String>,
    qr_secret_box: Option<String>,
    qr_public_box: Option<String>,
    forward_msg: Option<MessageVm>,
    bubbles: theme::BubblePrefs,
    chat_themes: HashMap<String, store::ChatThemePref>,
}

impl VestenDesktop {
    fn new() -> (Self, Task<Message>) {
        tray::init(ICON_256_PNG);
        let session = store::load_session();
        let prefs = store::load_prefs();
        let keep_in_background = prefs.keep_in_background;
        let refresh_secs = prefs.refresh_secs.clamp(2, 15);
        let is_syncing = session.is_some();
        let autostart_enabled = autostart::is_enabled();
        let saved_accounts = prefs.saved_accounts.clone();
        let bubbles = theme::BubblePrefs {
            outgoing: prefs.outgoing_bubble.clone(),
            incoming: prefs.incoming_bubble.clone(),
            radius: prefs.bubble_radius,
            font_size: prefs.message_font_size,
        };
        let chat_themes = prefs.chat_themes.clone();
        theme::set_bubble_prefs(&bubbles);
        let pin_enabled = store::has_pin();
        let pin_locked = session.is_some() && pin_enabled;
        let lang = Language::from_code(&prefs.language);
        let active_theme_id = prefs.active_theme_id.clone();
        let custom_themes = prefs.custom_themes.clone();
        let resolved = theme::resolve_theme(&active_theme_id, &custom_themes);
        theme::set_active_spec(&resolved);
        let mut snap = Snapshot::default();
        let mut msg_cache = HashMap::new();
        let mut outbox = Vec::new();
        if let Some(meta) = &session {
            snap.user_id = meta.user_id.clone();
            snap.handle = meta.handle.clone();
            let cached = chat_cache::load_chat_cache(&meta.user_id);
            snap.display_name = if cached.display_name.is_empty() {
                meta.handle.clone()
            } else {
                cached.display_name
            };
            snap.bio = cached.bio;
            snap.status = cached.status;
            snap.friends = cached.friends;
            snap.conversations = cached.conversations;
            snap.moments = cached.moments;
            snap.plans = cached.plans;
            msg_cache = cached.messages;
            outbox = cached.outbox;
        }
        let initial_task = if session.is_some() {
            Task::batch(vec![
                Self::fetch_refresh_task(
                    DEFAULT_ORIGIN.to_string(),
                    session.clone(),
                    HashSet::new(),
                    HashSet::new(),
                ),
                Self::check_update_task(DEFAULT_ORIGIN.to_string()),
            ])
        } else {
            Self::check_update_task(DEFAULT_ORIGIN.to_string())
        };
        let app = Self {
            origin: DEFAULT_ORIGIN.to_string(),
            lang,
            active_theme_id,
            custom_themes,
            studio: theme_studio::StudioState::default(),
            mark_handle: iced_image::Handle::from_bytes(MARK_PNG.to_vec()),
            session,
            route: Route::Home,
            prev_route: Route::Home,
            active_ember_id: None,
            viewing_image_id: None,
            ember_composer_open: false,
            ember_caption: String::new(),
            ember_audience: "friends".to_string(),
            ember_crew_id: None,
            ember_ttl: 24,
            ember_photo: None,
            ember_preview_handle: None,
            crew_drawer_open: false,
            profile_tab: ProfileTab::Posts,
            auth_tab: 0,
            auth_handle: String::new(),
            auth_name: String::new(),
            auth_password: String::new(),
            handle_avail: None,
            recover_code: String::new(),
            recover_new_pass: String::new(),
            recover_email: String::new(),
            recover_token: None,
            recover_backup: None,
            recover_handle: String::new(),
            busy: false,
            error: None,
            notice: None,
            recovery_codes: Vec::new(),
            snap,
            security: SecuritySnapshot::default(),
            archived_moments: Vec::new(),
            avatar_handles: HashMap::new(),
            media_handles: HashMap::new(),
            media_bytes: HashMap::new(),
            media_failed: HashSet::new(),
            media_uploading: 0,
            is_offline: false,
            outbox,
            flushing_outbox: false,
            voice_recorder: voice_recorder::VoiceRecorder::default(),
            voice_started: None,
            active_thread_id: None,
            msg_cache,
            messages: Vec::new(),
            messages_next_token: None,
            draft_message: String::new(),
            last_typing_sent: None,
            search_chats: String::new(),
            search_messages: String::new(),
            reply_target: None,
            edit_msg_id: None,
            edit_msg_draft: String::new(),
            friend_input: String::new(),
            safety_peer: None,
            crew_name: String::new(),
            crew_note: String::new(),
            crew_selected: Vec::new(),
            crew_invites: Vec::new(),
            latest_invite_link: None,
            invite_input: String::new(),
            invite_preview: None,
            post_kind: "moment".to_string(),
            post_audience: "friends".to_string(),
            post_crew_id: None,
            post_ttl: 24,
            post_draft: String::new(),
            post_photos: Vec::new(),
            post_preview_handles: Vec::new(),
            edit_moment_target: None,
            edit_moment_draft: String::new(),
            comment_target: None,
            comment_draft: String::new(),
            plan_title: String::new(),
            plan_date: time_util::default_plan_date(),
            plan_time: "18:00".to_string(),
            plan_location: String::new(),
            plan_notes: String::new(),
            edit_name: String::new(),
            edit_bio: String::new(),
            edit_status: String::new(),
            handle_draft: String::new(),
            step_up_pass: String::new(),
            new_pass_draft: String::new(),
            email_draft: String::new(),
            email_code_draft: String::new(),
            email_busy: false,
            email_error: None,
            email_notice: None,
            delete_confirm: String::new(),
            update_info: None,
            update_downloading: false,
            last_unread_chat: None,
            last_unread_notif: None,
            pin_enabled,
            pin_locked,
            signed_out_notice: None,
            pin_input: String::new(),
            pin_draft: String::new(),
            pin_error: None,
            keep_in_background,
            refresh_secs,
            is_syncing,
            autostart_enabled,
            saved_accounts,
            qr_code_text: None,
            qr_poll_token: None,
            qr_secret_box: None,
            qr_public_box: None,
            forward_msg: None,
            bubbles,
            chat_themes,
        };
        (app, initial_task)
    }

    fn t(&self, key: TextKey) -> &'static str {
        tr(self.lang, key)
    }

    fn title(&self) -> String {
        String::from("Vesten")
    }

    fn theme(&self) -> Theme {
        let spec = theme::resolve_theme(&self.active_theme_id, &self.custom_themes);
        theme::build_iced_theme(&spec)
    }

    fn subscription(&self) -> Subscription<Message> {
        let mut subs = vec![
            iced::window::close_requests().map(Message::WindowCloseRequested),
            iced::time::every(Duration::from_millis(250)).map(|_| Message::TrayTick),
        ];
        if self.session.is_some() {
            subs.push(
                iced::time::every(Duration::from_secs(self.refresh_secs.clamp(2, 15)))
                    .map(|_| Message::Tick),
            );
            subs.push(iced::event::listen_raw(|event, _status, _window| {
                if let iced::Event::Keyboard(iced::keyboard::Event::KeyPressed {
                    key, modifiers, ..
                }) = event
                {
                    let is_v = matches!(key, iced::keyboard::Key::Character(ref c) if &**c == "v" || &**c == "V");
                    let is_paste = matches!(key, iced::keyboard::Key::Named(iced::keyboard::key::Named::Paste));
                    if modifiers.control() && (is_v || is_paste) {
                        return Some(Message::PasteImageRequested);
                    }
                }
                None
            }));
        }
        Subscription::batch(subs)
    }

    fn persist_prefs(&self) {
        let mut prefs = store::load_prefs();
        prefs.language = self.lang.code().to_string();
        prefs.active_theme_id = self.active_theme_id.clone();
        prefs.custom_themes = self.custom_themes.clone();
        prefs.keep_in_background = self.keep_in_background;
        prefs.refresh_secs = self.refresh_secs.clamp(2, 15);
        prefs.outgoing_bubble = self.bubbles.outgoing.clone();
        prefs.incoming_bubble = self.bubbles.incoming.clone();
        prefs.bubble_radius = self.bubbles.radius;
        prefs.message_font_size = self.bubbles.font_size;
        prefs.chat_themes = self.chat_themes.clone();
        let _ = store::save_prefs(&prefs);
    }

    fn apply_theme_spec(&self) {
        let spec = theme::resolve_theme(&self.active_theme_id, &self.custom_themes);
        theme::set_active_spec(&spec);
    }

    fn apply_wheel_hex(&mut self, hex: String) {
        match self.studio.wheel_target {
            "bubbleOut" => {
                self.bubbles.outgoing = Some(hex);
                theme::set_bubble_prefs(&self.bubbles);
                self.persist_prefs();
            }
            "bubbleIn" => {
                self.bubbles.incoming = Some(hex);
                theme::set_bubble_prefs(&self.bubbles);
                self.persist_prefs();
            }
            field => {
                let mut spec = theme::resolve_theme(&self.active_theme_id, &self.custom_themes);
                let live_id = "custom-live".to_string();
                if theme::is_preset_id(&spec.id) {
                    spec.id = live_id.clone();
                    spec.name = "Custom".to_string();
                }
                match field {
                    "bg" => spec.bg = hex.clone(),
                    "surface" => spec.surface = hex.clone(),
                    _ => spec.accent = hex.clone(),
                }
                let clean = theme::sanitize_spec(&spec);
                self.studio.draft = clean.clone();
                self.studio.set_field(field, hex);
                if let Some(slot) = self.custom_themes.iter_mut().find(|t| t.id == clean.id) {
                    *slot = clean.clone();
                } else {
                    self.custom_themes.push(clean.clone());
                }
                self.active_theme_id = clean.id.clone();
                theme::set_active_spec(&clean);
                self.persist_prefs();
            }
        }
    }

    fn persist_chat_cache(&self) {
        if let Some(meta) = &self.session {
            chat_cache::save_chat_cache(
                &meta.user_id,
                &chat_cache::ChatCacheData {
                    display_name: self.snap.display_name.clone(),
                    bio: self.snap.bio.clone(),
                    status: self.snap.status.clone(),
                    friends: self.snap.friends.clone(),
                    conversations: self.snap.conversations.clone(),
                    moments: self.snap.moments.clone(),
                    plans: self.snap.plans.clone(),
                    messages: self.msg_cache.clone(),
                    outbox: self.outbox.clone(),
                },
            );
        }
    }

    fn flush_outbox_task(&mut self) -> Task<Message> {
        if self.flushing_outbox || self.outbox.is_empty() {
            return Task::none();
        }
        let Some(meta) = self.session.clone() else {
            return Task::none();
        };
        let Some(item) = self.outbox.first().cloned() else {
            return Task::none();
        };
        let Some(conv) = self
            .snap
            .conversations
            .iter()
            .find(|c| c.id == item.conversation_id)
            .cloned()
        else {
            return Task::none();
        };
        self.flushing_outbox = true;
        let origin = self.origin.clone();
        let ret_cb = item.conversation_id.clone();
        let send_id = item.id.clone();
        let send_id_cb = send_id.clone();
        let body = item.text.clone();
        let reply_to = item.reply_to_id.clone();
        let my_id = self.snap.user_id.clone();
        let my_handle = self.snap.handle.clone();
        let fmap: HashMap<String, String> = self
            .snap
            .friends
            .iter()
            .map(|f| (f.id.clone(), f.handle.clone()))
            .collect();
        Task::perform(
            async move {
                let mut api = ApiClient::new(origin).map_err(|e| e.to_string())?;
                api.set_token(Some(meta.token));
                let env = encrypt_text_message(&conv.key_b64, &body).map_err(|e| e.to_string())?;
                let raw = api
                    .send_message(
                        &conv.id,
                        &send_id,
                        &env.ciphertext,
                        &env.nonce,
                        reply_to.as_deref(),
                    )
                    .await
                    .map_err(|e| e.to_string())?;
                Ok(ops::decode_single_message(
                    raw,
                    &conv.key_b64,
                    &my_id,
                    &my_handle,
                    &fmap,
                ))
            },
            move |res| Message::SendDone(ret_cb, send_id_cb.clone(), res),
        )
    }

    fn check_update_task(origin: String) -> Task<Message> {
        Task::perform(
            async move { updater::check_latest_update(&origin).await },
            Message::UpdateChecked,
        )
    }

    fn fetch_refresh_task(
        origin: String,
        session: Option<store::SessionMeta>,
        skip_avatars: HashSet<String>,
        skip_media: HashSet<String>,
    ) -> Task<Message> {
        let Some(meta) = session else {
            return Task::none();
        };
        let Some(ring) = meta.key_ring else {
            return Task::none();
        };
        Task::perform(
            async move {
                ops::load_snapshot(origin, meta.token, ring, skip_avatars, skip_media).await
            },
            Message::Refreshed,
        )
    }

    fn refresh_task(&self) -> Task<Message> {
        let skip_avatars: HashSet<String> = self.avatar_handles.keys().cloned().collect();
        let skip_media: HashSet<String> = self.media_handles.keys().cloned().collect();
        Self::fetch_refresh_task(
            self.origin.clone(),
            self.session.clone(),
            skip_avatars,
            skip_media,
        )
    }

    fn load_thread_task(&self, conv_id: String, page_token: Option<String>) -> Task<Message> {
        let Some(meta) = self.session.clone() else {
            return Task::none();
        };
        let Some(conv) = self.snap.conversations.iter().find(|c| c.id == conv_id).cloned() else {
            return Task::none();
        };
        let origin = self.origin.clone();
        let my_id = self.snap.user_id.clone();
        let my_handle = self.snap.handle.clone();
        let fmap: HashMap<String, String> = self
            .snap
            .friends
            .iter()
            .map(|f| (f.id.clone(), f.handle.clone()))
            .collect();
        let append_older = page_token.is_some();
        let ret_id = conv_id.clone();
        Task::perform(
            async move {
                ops::load_thread_messages(
                    origin,
                    meta.token,
                    conv_id,
                    conv.key_b64,
                    my_id,
                    my_handle,
                    fmap,
                    page_token,
                )
                .await
            },
            move |res| Message::OpenThreadDone(ret_id.clone(), append_older, res),
        )
    }

    fn load_security_task(&self) -> Task<Message> {
        let Some(meta) = self.session.clone() else {
            return Task::none();
        };
        let origin = self.origin.clone();
        Task::perform(
            async move { ops::load_security(origin, meta.token).await },
            Message::SecurityLoaded,
        )
    }

    fn load_archived_task(&self) -> Task<Message> {
        let Some(meta) = self.session.clone() else {
            return Task::none();
        };
        let Some(ring) = meta.key_ring else {
            return Task::none();
        };
        let origin = self.origin.clone();
        Task::perform(
            async move { ops::load_archived(origin, meta.token, ring).await },
            Message::ArchivedLoaded,
        )
    }

    fn load_invites_task(&self, conv_id: String) -> Task<Message> {
        let Some(meta) = self.session.clone() else {
            return Task::none();
        };
        let origin = self.origin.clone();
        Task::perform(
            async move {
                let mut api = ApiClient::new(origin).map_err(|e| e.to_string())?;
                api.set_token(Some(meta.token));
                api.list_crew_invites(&conv_id)
                    .await
                    .map_err(|e| e.to_string())
            },
            Message::InvitesLoaded,
        )
    }

    fn current_thread_id(&self) -> Option<&str> {
        match &self.route {
            Route::Thread(cid) => Some(cid.as_str()),
            _ => None,
        }
    }

    fn open_thread_state(&mut self, cid: &str) -> bool {
        let switching = self.active_thread_id.as_deref() != Some(cid);
        if switching {
            if let Some(prev) = self.active_thread_id.clone() {
                if !self.messages.is_empty() {
                    self.msg_cache.insert(prev, self.messages.clone());
                }
            }
            self.active_thread_id = Some(cid.to_string());
            self.messages = self.msg_cache.get(cid).cloned().unwrap_or_default();
            self.messages_next_token = None;
            self.search_messages.clear();
            self.crew_drawer_open = false;
        }
        self.reply_target = None;
        self.edit_msg_id = None;
        switching
    }

    fn update(&mut self, msg: Message) -> Task<Message> {
        match msg {
            Message::DismissBanner => {
                self.error = None;
                self.notice = None;
            }
            Message::DismissSignedOut => {
                self.signed_out_notice = None;
            }
            Message::SetLanguage(lang) => {
                self.lang = lang;
                self.persist_prefs();
            }
            Message::ThemeStudio(sm) => match sm {
                theme_studio::StudioMsg::SelectTheme(id) => {
                    self.active_theme_id = id;
                    self.apply_theme_spec();
                    let active = theme::resolve_theme(&self.active_theme_id, &self.custom_themes);
                    self.studio.sync_wheel_from_hex(&active.accent);
                    self.persist_prefs();
                }
                theme_studio::StudioMsg::NewTheme => {
                    let base = theme::resolve_theme(&self.active_theme_id, &self.custom_themes);
                    self.studio.open_new(&base);
                }
                theme_studio::StudioMsg::EditTheme(id) => {
                    if let Some(spec) = self.custom_themes.iter().find(|t| t.id == id).cloned() {
                        self.studio.open_edit(&spec);
                    }
                }
                theme_studio::StudioMsg::DuplicateTheme(id) => {
                    let base = theme::resolve_theme(&id, &self.custom_themes);
                    let mut dup = theme::sanitize_spec(&base);
                    dup.id = format!("custom-{}", time_util::now_unix_secs());
                    dup.name = format!("{} Copy", base.name);
                    self.custom_themes.push(dup.clone());
                    self.active_theme_id = dup.id;
                    self.apply_theme_spec();
                    self.persist_prefs();
                    self.notice = Some("Theme duplicated.".to_string());
                }
                theme_studio::StudioMsg::DeleteTheme(id) => {
                    if !theme::is_preset_id(&id) {
                        self.custom_themes.retain(|t| t.id != id);
                        if self.active_theme_id == id {
                            self.active_theme_id = "rosegold".to_string();
                            self.apply_theme_spec();
                        }
                        if self.studio.editing_id.as_deref() == Some(id.as_str()) {
                            self.studio.editor_open = false;
                            self.studio.editing_id = None;
                        }
                        self.persist_prefs();
                        self.notice = Some("Theme removed.".to_string());
                    }
                }
                theme_studio::StudioMsg::CloseEditor => {
                    self.studio.editor_open = false;
                    self.studio.editing_id = None;
                }
                theme_studio::StudioMsg::DraftName(v) => {
                    self.studio.draft.name = v;
                }
                theme_studio::StudioMsg::DraftIsDark(v) => {
                    self.studio.draft.is_dark = v;
                }
                theme_studio::StudioMsg::DraftField(field, v) => {
                    self.studio.set_field(field, v.clone());
                    let live = theme::sanitize_spec(&self.studio.draft);
                    theme::set_active_spec(&live);
                    if self.studio.wheel_target == field {
                        self.studio.sync_wheel_from_hex(&v);
                    }
                }
                theme_studio::StudioMsg::WheelTarget(target) => {
                    self.studio.wheel_target = target;
                    let current = match target {
                        "bubbleOut" => self
                            .bubbles
                            .outgoing
                            .clone()
                            .unwrap_or_else(|| theme::active_spec().accent),
                        "bubbleIn" => self
                            .bubbles
                            .incoming
                            .clone()
                            .unwrap_or_else(|| theme::active_spec().elevated),
                        other => {
                            let base = theme::resolve_theme(&self.active_theme_id, &self.custom_themes);
                            match other {
                                "bg" => base.bg,
                                "surface" => base.surface,
                                _ => base.accent,
                            }
                        }
                    };
                    self.studio.sync_wheel_from_hex(&current);
                }
                theme_studio::StudioMsg::WheelPick(h, s) => {
                    self.studio.wheel_hue = h;
                    self.studio.wheel_sat = s;
                    let hex = theme::color_to_hex(theme::hsv_to_rgb(h, s, self.studio.wheel_val));
                    self.apply_wheel_hex(hex);
                }
                theme_studio::StudioMsg::WheelBrightness(v) => {
                    self.studio.wheel_val = v;
                    let hex = theme::color_to_hex(theme::hsv_to_rgb(
                        self.studio.wheel_hue,
                        self.studio.wheel_sat,
                        v,
                    ));
                    self.apply_wheel_hex(hex);
                }
                theme_studio::StudioMsg::BubbleRadius(r) => {
                    self.bubbles.radius = r;
                    theme::set_bubble_prefs(&self.bubbles);
                    self.persist_prefs();
                }
                theme_studio::StudioMsg::BubbleFontSize(sz) => {
                    self.bubbles.font_size = sz;
                    theme::set_bubble_prefs(&self.bubbles);
                    self.persist_prefs();
                }
                theme_studio::StudioMsg::ResetBubbles => {
                    self.bubbles = theme::BubblePrefs::default();
                    theme::set_bubble_prefs(&self.bubbles);
                    self.persist_prefs();
                }
                theme_studio::StudioMsg::SaveDraft => {
                    let mut spec = theme::sanitize_spec(&self.studio.draft);
                    if let Some(existing_id) = self.studio.editing_id.take() {
                        spec.id = existing_id.clone();
                        if let Some(slot) =
                            self.custom_themes.iter_mut().find(|t| t.id == existing_id)
                        {
                            *slot = spec.clone();
                        } else {
                            self.custom_themes.push(spec.clone());
                        }
                    } else {
                        if theme::is_preset_id(&spec.id) {
                            spec.id = format!("custom-{}", time_util::now_unix_secs());
                        }
                        self.custom_themes.push(spec.clone());
                    }
                    self.active_theme_id = spec.id;
                    self.studio.editor_open = false;
                    self.apply_theme_spec();
                    self.persist_prefs();
                    self.notice = Some("Theme saved.".to_string());
                }
                theme_studio::StudioMsg::JsonBuffer(v) => {
                    self.studio.json_buffer = v;
                }
                theme_studio::StudioMsg::ExportJson => {
                    let spec = theme::resolve_theme(&self.active_theme_id, &self.custom_themes);
                    if let Ok(json) = serde_json::to_string(&spec) {
                        self.studio.json_buffer = json;
                        self.notice = Some("Active theme JSON exported below.".to_string());
                    }
                }
                theme_studio::StudioMsg::CopyJson => {
                    let spec = theme::resolve_theme(&self.active_theme_id, &self.custom_themes);
                    let text = if self.studio.json_buffer.trim().is_empty() {
                        serde_json::to_string(&spec).unwrap_or_default()
                    } else {
                        self.studio.json_buffer.clone()
                    };
                    self.studio.json_buffer = text.clone();
                    self.notice = Some("Theme JSON copied.".to_string());
                    return iced::clipboard::write(text);
                }
                theme_studio::StudioMsg::ImportJson => {
                    match theme_studio::parse_import_json(&self.studio.json_buffer) {
                        Ok(list) => {
                            let mut last_id = self.active_theme_id.clone();
                            for mut spec in list {
                                if theme::is_preset_id(&spec.id)
                                    || self.custom_themes.iter().any(|t| t.id == spec.id)
                                {
                                    spec.id = format!("custom-{}", time_util::now_unix_secs());
                                }
                                last_id = spec.id.clone();
                                self.custom_themes.push(spec);
                            }
                            self.active_theme_id = last_id;
                            self.apply_theme_spec();
                            self.persist_prefs();
                            self.notice = Some("Theme imported.".to_string());
                            self.error = None;
                        }
                        Err(e) => self.error = Some(e),
                    }
                }
            },
            Message::AuthTab(t) => {
                self.auth_tab = t;
                self.error = None;
                self.notice = None;
            }
            Message::AuthHandle(v) => {
                self.auth_handle = v.clone();
                if self.auth_tab == 1 && v.trim().len() >= 3 {
                    let origin = self.origin.clone();
                    let clean = v.trim().trim_start_matches('@').to_lowercase();
                    return Task::perform(
                        async move {
                            let api = ApiClient::new(origin).map_err(|e| e.to_string())?;
                            let r = api
                                .handle_available(&clean)
                                .await
                                .map_err(|e| e.to_string())?;
                            Ok((r.available, r.reason))
                        },
                        Message::HandleAvail,
                    );
                }
                self.handle_avail = None;
            }
            Message::HandleAvail(res) => {
                self.handle_avail = res.ok();
            }
            Message::AuthDisplayName(v) => self.auth_name = v,
            Message::AuthPassword(v) => self.auth_password = v,
            Message::RecoverCode(v) => self.recover_code = v,
            Message::RecoverNewPassword(v) => self.recover_new_pass = v,
            Message::RecoverEmail(v) => self.recover_email = v,
            Message::SubmitRecoverStart => {
                let origin = self.origin.clone();
                let handle = self
                    .auth_handle
                    .trim()
                    .trim_start_matches('@')
                    .to_lowercase();
                let code = self.recover_code.clone();
                self.busy = true;
                self.error = None;
                return Task::perform(
                    async move {
                        let api = ApiClient::new(origin).map_err(|e| e.to_string())?;
                        let hash = hash_recovery_code(&code);
                        let res = api
                            .recovery_start(&handle, &hash)
                            .await
                            .map_err(|e| e.to_string())?;
                        Ok((handle, res.reset_token, res.wrapped_backup))
                    },
                    Message::RecoverStarted,
                );
            }
            Message::RecoverStarted(res) => {
                self.busy = false;
                match res {
                    Ok((h, tok, wrapped)) => {
                        self.recover_handle = h;
                        self.recover_token = Some(tok);
                        self.recover_backup = Some(wrapped);
                    }
                    Err(e) => self.error = Some(e),
                }
            }
            Message::SubmitRecoverComplete => {
                let Some(tok) = self.recover_token.clone() else {
                    return Task::none();
                };
                let Some(wrapped) = self.recover_backup.clone() else {
                    return Task::none();
                };
                let origin = self.origin.clone();
                let code = self.recover_code.clone();
                let new_pass = self.recover_new_pass.clone();
                if new_pass.len() < 10 {
                    self.error = Some("Password must be at least 10 characters.".to_string());
                    return Task::none();
                }
                self.busy = true;
                return Task::perform(
                    async move {
                        let api = ApiClient::new(origin).map_err(|e| e.to_string())?;
                        let ring = recover_key_ring(&wrapped, &code).map_err(|e| e.to_string())?;
                        let salt = new_salt();
                        let derived = derive_master(&new_pass, &salt).map_err(|e| e.to_string())?;
                        let backup =
                            wrap_key_ring(&ring, &derived.wrap_key).map_err(|e| e.to_string())?;
                        let kit = generate_recovery_kit(&ring).map_err(|e| e.to_string())?;
                        let auth = api
                            .recovery_complete(&tok, &derived.auth_key, &salt, &backup, &kit.entries)
                            .await
                            .map_err(|e| e.to_string())?;
                        let token = auth
                            .token
                            .ok_or_else(|| "Missing session token".to_string())?;
                        Ok((
                            store::SessionMeta {
                                user_id: auth.user.id,
                                handle: auth.user.handle,
                                token,
                                key_ring: Some(ring),
                            },
                            kit.codes,
                            None,
                        ))
                    },
                    Message::AuthDone,
                );
            }
            Message::SubmitEmailReset => {
                let origin = self.origin.clone();
                let addr = self.recover_email.trim().to_string();
                return Task::perform(
                    async move {
                        let api = ApiClient::new(origin).map_err(|e| e.to_string())?;
                        api.request_email_reset(&addr)
                            .await
                            .map_err(|e| e.to_string())?;
                        Ok("If that verified email is linked, a reset link was sent.".to_string())
                    },
                    Message::ActionDone,
                );
            }
            Message::SubmitAuth => {
                let handle = self
                    .auth_handle
                    .trim()
                    .trim_start_matches('@')
                    .to_lowercase();
                let pass = self.auth_password.clone();
                let name = self.auth_name.clone();
                let is_reg = self.auth_tab == 1;
                let origin = self.origin.clone();
                if handle.is_empty() || pass.is_empty() {
                    self.error = Some("Enter your handle and password.".to_string());
                    return Task::none();
                }
                if is_reg && (handle.len() < 3 || pass.len() < 10) {
                    self.error = Some("Pick a handle (3+ chars) and password (10+ chars).".to_string());
                    return Task::none();
                }
                let prev_ip = if is_reg {
                    None
                } else {
                    store::get_last_login_ip(&handle)
                };
                self.busy = true;
                self.error = None;
                return Task::perform(
                    async move {
                        let api = ApiClient::new(origin.clone()).map_err(|e| e.to_string())?;
                        if is_reg {
                            let salt = new_salt();
                            let derived = derive_master(&pass, &salt).map_err(|e| e.to_string())?;
                            let ring = create_key_ring();
                            let backup = wrap_key_ring(&ring, &derived.wrap_key)
                                .map_err(|e| e.to_string())?;
                            let prof_name = if name.trim().is_empty() {
                                handle.clone()
                            } else {
                                name.trim().to_string()
                            };
                            let prof = encrypt_profile(
                                &ring.profile_key,
                                &ProfileData {
                                    display_name: prof_name,
                                    bio: String::new(),
                                    status: String::new(),
                                },
                            )
                            .map_err(|e| e.to_string())?;
                            let self_wrapped =
                                wrap_key_for(&ring.profile_key, &ring.box_public_key)
                                    .map_err(|e| e.to_string())?;
                            let kit = generate_recovery_kit(&ring).map_err(|e| e.to_string())?;
                            let auth = api
                                .register(
                                    &handle,
                                    &derived.auth_key,
                                    &salt,
                                    &ring.box_public_key,
                                    &ring.sign_public_key,
                                    &backup,
                                    &prof.ciphertext,
                                    &prof.nonce,
                                    &self_wrapped,
                                    &kit.entries,
                                )
                                .await
                                .map_err(|e| e.to_string())?;
                            let token = auth
                                .token
                                .ok_or_else(|| "Missing session token".to_string())?;
                            Ok((
                                store::SessionMeta {
                                    user_id: auth.user.id,
                                    handle: auth.user.handle,
                                    token,
                                    key_ring: Some(ring),
                                },
                                kit.codes,
                                None,
                            ))
                        } else {
                            let salt = api.prelogin(&handle).await.map_err(|e| e.to_string())?;
                            let derived = derive_master(&pass, &salt).map_err(|e| e.to_string())?;
                            let (auth, client_ip) = ops::login_with_ip_hint(
                                &origin,
                                &handle,
                                &derived.auth_key,
                                prev_ip,
                            )
                            .await?;
                            let token = auth
                                .token
                                .ok_or_else(|| "Missing session token".to_string())?;
                            let backup = auth
                                .key_backup
                                .ok_or_else(|| "Missing key backup".to_string())?;
                            let ring = unwrap_key_ring(&backup, &derived.wrap_key)
                                .map_err(|e| e.to_string())?;
                            Ok((
                                store::SessionMeta {
                                    user_id: auth.user.id,
                                    handle: auth.user.handle,
                                    token,
                                    key_ring: Some(ring),
                                },
                                Vec::new(),
                                client_ip,
                            ))
                        }
                    },
                    Message::AuthDone,
                );
            }
            Message::AuthDone(res) => {
                self.busy = false;
                match res {
                    Ok((meta, codes, client_ip)) => {
                        if let Some(ip) = client_ip {
                            store::set_last_login_ip(&meta.handle, &ip);
                        }
                        let _ = store::save_session(&meta);
                        store::save_account_slot(&meta.user_id, &meta.handle);
                        self.saved_accounts = store::load_prefs().saved_accounts;
                        self.qr_code_text = None;
                        self.qr_poll_token = None;
                        self.qr_secret_box = None;
                        self.qr_public_box = None;
                        let cached = chat_cache::load_chat_cache(&meta.user_id);
                        self.msg_cache = cached.messages;
                        self.outbox = cached.outbox;
                        self.snap.display_name = if cached.display_name.is_empty() {
                            meta.handle.clone()
                        } else {
                            cached.display_name
                        };
                        self.snap.bio = cached.bio;
                        self.snap.status = cached.status;
                        self.snap.friends = cached.friends;
                        self.snap.conversations = cached.conversations;
                        self.snap.moments = cached.moments;
                        self.snap.plans = cached.plans;
                        self.session = Some(meta.clone());
                        self.recovery_codes = codes;
                        self.recover_token = None;
                        self.recover_backup = None;
                        self.auth_password.clear();
                        self.last_unread_chat = None;
                        self.last_unread_notif = None;
                        self.route = Route::Home;
                        return Self::fetch_refresh_task(
                            self.origin.clone(),
                            Some(meta),
                            HashSet::new(),
                            HashSet::new(),
                        );
                    }
                    Err(e) => self.error = Some(e),
                }
            }
            Message::DismissCodes => self.recovery_codes.clear(),
            Message::SignOut => {
                if let Some(meta) = self.session.take() {
                    chat_cache::clear_chat_cache(&meta.user_id);
                    let origin = self.origin.clone();
                    tokio::spawn(async move {
                        if let Ok(mut api) = ApiClient::new(origin) {
                            api.set_token(Some(meta.token));
                            let _ = api.logout().await;
                        }
                    });
                }
                store::clear_session();
                self.avatar_handles.clear();
                self.media_handles.clear();
                media_cache::clear_all();
                self.snap = Snapshot::default();
                self.msg_cache.clear();
                self.messages.clear();
                self.active_thread_id = None;
                self.avatar_handles.clear();
                self.media_handles.clear();
                self.active_ember_id = None;
                self.ember_composer_open = false;
                self.last_unread_chat = None;
                self.last_unread_notif = None;
                self.route = Route::Home;
            }
            Message::OpenUserProfile(uid) => {
                self.active_ember_id = None;
                self.ember_composer_open = false;
                if !uid.is_empty() {
                    if uid == self.snap.user_id {
                        self.route = Route::Profile;
                        return self.load_archived_task();
                    }
                    if !matches!(self.route, Route::UserProfile(_)) {
                        self.prev_route = self.route.clone();
                    }
                    self.route = Route::UserProfile(uid);
                }
            }
            Message::CloseUserProfile => {
                let target = self.prev_route.clone();
                self.route = target;
            }
            Message::OpenEmberViewer(id) => {
                self.active_ember_id = Some(id);
            }
            Message::CloseEmberViewer => {
                self.active_ember_id = None;
            }
            Message::OpenImageViewer(id) => {
                self.viewing_image_id = Some(id);
            }
            Message::CloseImageViewer => {
                self.viewing_image_id = None;
            }
            Message::OpenEmberComposer => {
                self.ember_composer_open = true;
                self.ember_caption.clear();
                self.ember_audience = "friends".to_string();
                self.ember_ttl = 24;
                self.ember_photo = None;
                self.ember_preview_handle = None;
                self.error = None;
            }
            Message::CloseEmberComposer => {
                self.ember_composer_open = false;
                self.ember_photo = None;
                self.ember_preview_handle = None;
            }
            Message::ToggleCrewDrawer => {
                self.crew_drawer_open = !self.crew_drawer_open;
                if self.crew_drawer_open {
                    if let Route::Thread(cid) = &self.route {
                        let cid = cid.clone();
                        if let Some(c) = self.snap.conversations.iter().find(|c| c.id == cid) {
                            self.crew_name = c.title.clone();
                            self.crew_note = c.note.clone();
                        }
                        self.latest_invite_link = None;
                        return self.load_invites_task(cid);
                    }
                }
            }
            Message::SetProfileTab(tab) => {
                self.profile_tab = tab;
                if tab == ProfileTab::Archived {
                    return self.load_archived_task();
                }
            }
            Message::Navigate(target) => {
                if !matches!(target, Route::UserProfile(_)) {
                    self.active_ember_id = None;
                }
                self.route = target.clone();
                self.error = None;
                self.notice = None;
                match target {
                    Route::Thread(cid) => {
                        self.open_thread_state(&cid);
                        return self.load_thread_task(cid, None);
                    }
                    Route::CrewInfo(cid) => {
                        if let Some(c) = self.snap.conversations.iter().find(|c| c.id == cid) {
                            self.crew_name = c.title.clone();
                            self.crew_note = c.note.clone();
                        }
                        self.latest_invite_link = None;
                        return self.load_invites_task(cid);
                    }
                    Route::EditPlan(pid) => {
                        if let Some(p) = self.snap.plans.iter().find(|p| p.id == pid) {
                            self.plan_title = p.title.clone();
                            self.plan_location = p.location.clone();
                            self.plan_notes = p.notes.clone();
                        }
                    }
                    Route::CreatePlan(_) => {
                        self.plan_title.clear();
                        self.plan_location.clear();
                        self.plan_notes.clear();
                    }
                    Route::CreateCrew => {
                        self.crew_name.clear();
                        self.crew_note.clear();
                        self.crew_selected.clear();
                    }
                    Route::Settings => {
                        self.handle_draft = self.snap.handle.clone();
                        return self.load_security_task();
                    }
                    Route::Profile => {
                        return self.load_archived_task();
                    }
                    Route::Activity => {
                        self.snap.unread_notifications = 0;
                        self.last_unread_notif = Some(0);
                        let now = time_util::now_iso_utc();
                        for n in &mut self.snap.notifications {
                            if n.read_at.is_none() {
                                n.read_at = Some(now.clone());
                            }
                        }
                        if let Some(meta) = self.session.clone() {
                            let origin = self.origin.clone();
                            return Task::perform(
                                async move {
                                    let mut api = ApiClient::new(origin).map_err(|e| e.to_string())?;
                                    api.set_token(Some(meta.token));
                                    api.mark_notifications_read()
                                        .await
                                        .map_err(|e| e.to_string())?;
                                    Ok::<String, String>(String::new())
                                },
                                |_| Message::Tick,
                            );
                        }
                    }
                    _ => {}
                }
            }
            Message::SetRefreshSecs(secs) => {
                self.refresh_secs = secs.clamp(2, 15);
                self.persist_prefs();
            }
            Message::Refresh => {
                self.is_syncing = true;
                let mut tasks = vec![self.refresh_task()];
                if let Route::Thread(cid) = &self.route {
                    tasks.push(self.load_thread_task(cid.clone(), None));
                }
                return Task::batch(tasks);
            }
            Message::Tick => {
                if self.is_syncing {
                    return Task::none();
                }
                self.is_syncing = true;
                let mut tasks = vec![self.refresh_task()];
                if let Route::Thread(cid) = &self.route {
                    tasks.push(self.load_thread_task(cid.clone(), None));
                }
                return Task::batch(tasks);
            }
            Message::Refreshed(res) => match res {
                Ok(snap) => {
                    self.is_syncing = false;
                    self.is_offline = false;
                    let unread_total: u32 = snap.conversations.iter().map(|c| c.unread).sum();
                    let mut got_alert = false;
                    if let Some(prev_chat) = self.last_unread_chat {
                        if unread_total > prev_chat {
                            let delta = unread_total - prev_chat;
                            let (title, preview) = snap
                                .conversations
                                .iter()
                                .find(|c| c.unread > 0)
                                .map(|c| {
                                    let t = if c.title.trim().is_empty() {
                                        "Vesten".to_string()
                                    } else {
                                        c.title.clone()
                                    };
                                    let p = if c.preview.trim().is_empty() {
                                        "New encrypted message".to_string()
                                    } else {
                                        c.preview.clone()
                                    };
                                    (t, p)
                                })
                                .unwrap_or_else(|| {
                                    (
                                        "Vesten".to_string(),
                                        if delta == 1 {
                                            "New encrypted message".to_string()
                                        } else {
                                            format!("{delta} new encrypted messages")
                                        },
                                    )
                                });
                            send_desktop_notification(&title, &preview);
                            got_alert = true;
                        }
                    } else if unread_total > 0 {
                        let (title, body) = if unread_total == 1 {
                            snap.conversations
                                .iter()
                                .find(|c| c.unread > 0)
                                .map(|c| {
                                    let t = if c.title.trim().is_empty() {
                                        "Vesten".to_string()
                                    } else {
                                        c.title.clone()
                                    };
                                    let b = if c.preview.trim().is_empty() {
                                        "1 unread message".to_string()
                                    } else {
                                        c.preview.clone()
                                    };
                                    (t, b)
                                })
                                .unwrap_or_else(|| ("Vesten".to_string(), "1 unread message".to_string()))
                        } else {
                            ("Vesten".to_string(), format!("{unread_total} unread messages"))
                        };
                        send_desktop_notification(&title, &body);
                        got_alert = true;
                    }
                    self.last_unread_chat = Some(unread_total);
                    tray::set_unread(unread_total);

                    if let Some(prev_notif) = self.last_unread_notif {
                        if snap.unread_notifications > prev_notif {
                            let body = snap
                                .notifications
                                .first()
                                .map(|n| {
                                    let actor = n.actor_handle.as_deref().unwrap_or("Someone");
                                    match n.kind.as_str() {
                                        "friend_request" => format!("@{actor} sent a friend request"),
                                        "friend_accept" => format!("@{actor} accepted your request"),
                                        "moment" => format!("@{actor} shared a Moment"),
                                        "ember" => format!("@{actor} lit an Ember"),
                                        "comment" => format!("@{actor} replied to your post"),
                                        "warm" => format!("@{actor} warmed your post"),
                                        "plan" => "A new Plan was added".to_string(),
                                        _ => "New activity in Vesten".to_string(),
                                    }
                                })
                                .unwrap_or_else(|| "New activity in Vesten".to_string());
                            send_desktop_notification("Vesten Activity", &body);
                            got_alert = true;
                        }
                    }
                    self.last_unread_notif = Some(snap.unread_notifications);

                    for (uid, bytes) in &snap.avatars {
                        if !self.avatar_handles.contains_key(uid) {
                            self.avatar_handles.insert(uid.clone(), decode_handle(bytes));
                        }
                    }
                    for (mid, bytes) in &snap.media {
                        if !self.media_handles.contains_key(mid) {
                            self.media_handles.insert(mid.clone(), decode_handle(bytes));
                        }
                    }
                    if self.edit_name.is_empty() {
                        self.edit_name = snap.display_name.clone();
                    }
                    if self.edit_bio.is_empty() {
                        self.edit_bio = snap.bio.clone();
                    }
                    if self.edit_status.is_empty() {
                        self.edit_status = snap.status.clone();
                    }
                    self.snap = snap;
                    self.persist_chat_cache();
                    let flush_task = self.flush_outbox_task();
                    if got_alert {
                        return Task::batch(vec![
                            flush_task,
                            iced::window::latest().and_then(|id| {
                                iced::window::request_user_attention(
                                    id,
                                    Some(iced::window::UserAttention::Informational),
                                )
                            }),
                        ]);
                    }
                    return flush_task;
                }
                Err(e) => {
                    self.is_syncing = false;
                    let lower = e.to_ascii_lowercase();
                    if lower.contains("sign in again") && self.session.is_some() {
                        if let Some(meta) = self.session.take() {
                            chat_cache::clear_chat_cache(&meta.user_id);
                        }
                        store::clear_session();
                        self.avatar_handles.clear();
                        self.media_handles.clear();
                        self.snap = Snapshot::default();
                        self.msg_cache.clear();
                        self.messages.clear();
                        self.outbox.clear();
                        self.pin_locked = false;
                        self.signed_out_notice = Some(
                            "Your session ended because your password was changed or this device was signed out. Sign in again to continue.".to_string(),
                        );
                    } else {
                        self.is_offline = true;
                        self.error = Some(e);
                    }
                }
            },
            Message::LoadMoreMoments => {
                let Some(tok) = self.snap.moments_next_token.clone() else {
                    return Task::none();
                };
                let Some(meta) = self.session.clone() else {
                    return Task::none();
                };
                let Some(ring) = meta.key_ring else {
                    return Task::none();
                };
                let origin = self.origin.clone();
                return Task::perform(
                    async move { ops::load_more_moments(origin, meta.token, ring, tok).await },
                    Message::MoreMomentsLoaded,
                );
            }
            Message::MoreMomentsLoaded(res) => {
                if let Ok((extra, next, media)) = res {
                    self.snap.moments_next_token = next;
                    for (mid, bytes) in &media {
                        self.media_handles.insert(mid.clone(), decode_handle(bytes));
                    }
                    for m in extra {
                        if !self.snap.moments.iter().any(|x| x.id == m.id) {
                            self.snap.moments.push(m);
                        }
                    }
                }
            }
            Message::ArchivedLoaded(res) => {
                if let Ok((items, media)) = res {
                    for (mid, bytes) in &media {
                        self.media_handles.insert(mid.clone(), decode_handle(bytes));
                    }
                    self.archived_moments = items;
                }
            }
            Message::SecurityLoaded(res) => {
                if let Ok(s) = res {
                    self.security = s;
                }
            }
            Message::OpenThreadDone(cid, append_older, res) => {
                if self.route == Route::Thread(cid.clone()) {
                    if let Ok(loaded) = res {
                        self.is_offline = false;
                        for (mid, bytes) in loaded.media {
                            if let Some(handle) = try_decode_handle(&bytes) {
                                self.media_failed.remove(&mid);
                                self.media_handles.insert(mid.clone(), handle);
                            } else {
                                self.media_failed.insert(mid.clone());
                            }
                            self.media_bytes.insert(mid, bytes);
                        }
                        if append_older || self.messages_next_token.is_none() {
                            self.messages_next_token = loaded.next_token;
                        }
                        if loaded.marked_read_at.is_some() {
                            if let Some(conv) =
                                self.snap.conversations.iter_mut().find(|c| c.id == cid)
                            {
                                conv.unread = 0;
                            }
                            let unread_total: u32 =
                                self.snap.conversations.iter().map(|c| c.unread).sum();
                            self.last_unread_chat = Some(unread_total);
                            tray::set_unread(unread_total);
                        }
                        self.merge_messages(loaded.messages, append_older);
                        self.msg_cache.insert(cid.clone(), self.messages.clone());
                        self.persist_chat_cache();
                    } else {
                        self.is_offline = true;
                    }
                }
            }
            Message::LoadOlderMessages(cid) => {
                let tok = self.messages_next_token.clone();
                if tok.is_some() {
                    return self.load_thread_task(cid, tok);
                }
            }
            Message::TypingDone => {}
            Message::PasteImageRequested => {
                return Task::perform(
                    async move {
                        tokio::task::spawn_blocking(|| -> Option<PendingFile> {
                            let mut clipboard = arboard::Clipboard::new().ok()?;
                            let image = clipboard.get_image().ok()?;
                            let buffer = image::ImageBuffer::<image::Rgba<u8>, _>::from_raw(
                                image.width as u32,
                                image.height as u32,
                                image.bytes.into_owned(),
                            )?;
                            let mut png = Vec::new();
                            let mut cursor = std::io::Cursor::new(&mut png);
                            image::DynamicImage::ImageRgba8(buffer)
                                .write_to(&mut cursor, image::ImageFormat::Png)
                                .ok()?;
                            Some(PendingFile {
                                name: "pasted-image.png".to_string(),
                                mime: "image/png".to_string(),
                                kind: "image".to_string(),
                                bytes: png,
                            })
                        })
                        .await
                        .ok()
                        .flatten()
                    },
                    Message::ChatAttachmentPicked,
                );
            }
            Message::DraftMessage(v) => {
                self.draft_message = v;
                let typing_on = self
                    .snap
                    .settings
                    .as_ref()
                    .map(|s| s.typing_enabled)
                    .unwrap_or(true);
                let cooled = self
                    .last_typing_sent
                    .map(|t| t.elapsed() >= Duration::from_secs(3))
                    .unwrap_or(true);
                if typing_on && cooled && !self.draft_message.trim().is_empty() {
                    if let (Route::Thread(cid), Some(meta)) = (&self.route, self.session.clone()) {
                        self.last_typing_sent = Some(std::time::Instant::now());
                        let origin = self.origin.clone();
                        let conv = cid.clone();
                        return Task::perform(
                            async move {
                                let mut api = ApiClient::new(origin).map_err(|e| e.to_string())?;
                                api.set_token(Some(meta.token));
                                api.send_typing(&conv).await.map_err(|e| e.to_string())?;
                                Ok::<(), String>(())
                            },
                            |_| Message::TypingDone,
                        );
                    }
                }
            }
            Message::SearchChats(v) => self.search_chats = v,
            Message::SearchMessages(v) => self.search_messages = v,
            Message::SetReplyTo(m) => self.reply_target = m,
            Message::StartEditMessage(m) => {
                self.edit_msg_id = Some(m.id);
                self.edit_msg_draft = m.text;
            }
            Message::CancelEditMessage => {
                self.edit_msg_id = None;
                self.edit_msg_draft.clear();
            }
            Message::EditMessageDraft(v) => self.edit_msg_draft = v,
            Message::SubmitEditMessage => {
                let Some(mid) = self.edit_msg_id.take() else {
                    return Task::none();
                };
                let Route::Thread(cid) = &self.route else {
                    return Task::none();
                };
                let Some(conv) = self.snap.conversations.iter().find(|c| c.id == *cid).cloned()
                else {
                    return Task::none();
                };
                let Some(meta) = self.session.clone() else {
                    return Task::none();
                };
                let text = self.edit_msg_draft.trim().to_string();
                if text.is_empty() {
                    return Task::none();
                }
                if let Some(m) = self.messages.iter_mut().find(|m| m.id == mid) {
                    m.text = text.clone();
                    m.edited = true;
                }
                let origin = self.origin.clone();
                let ret = cid.clone();
                return Task::perform(
                    async move {
                        let mut api = ApiClient::new(origin).map_err(|e| e.to_string())?;
                        api.set_token(Some(meta.token));
                        let env = encrypt_text_message(&conv.key_b64, &text)
                            .map_err(|e| e.to_string())?;
                        api.edit_message(&mid, &env.ciphertext, &env.nonce)
                            .await
                            .map_err(|e| e.to_string())?;
                        Ok(())
                    },
                    move |r| Message::MutationDone(ret.clone(), r),
                );
            }
            Message::DeleteMessage(mid) => {
                let Route::Thread(cid) = &self.route else {
                    return Task::none();
                };
                let Some(meta) = self.session.clone() else {
                    return Task::none();
                };
                let mut deleted_media_id: Option<String> = None;
                if let Some(m) = self.messages.iter_mut().find(|m| m.id == mid) {
                    deleted_media_id = m.media_id.take();
                    m.deleted = true;
                    m.kind = "text".to_string();
                    m.media_name = None;
                    m.media_kind = None;
                    m.media_size = None;
                    m.text = "Message removed".to_string();
                }
                let origin = self.origin.clone();
                let ret = cid.clone();
                return Task::perform(
                    async move {
                        let mut api = ApiClient::new(origin).map_err(|e| e.to_string())?;
                        api.set_token(Some(meta.token));
                        if let Some(media_id) = deleted_media_id {
                            let _ = api.delete_media(&media_id).await;
                        }
                        api.delete_message(&mid).await.map_err(|e| e.to_string())?;
                        Ok(())
                    },
                    move |r| Message::MutationDone(ret.clone(), r),
                );
            }
            Message::ToggleReaction(target, emoji) => {
                let Route::Thread(cid) = &self.route else {
                    return Task::none();
                };
                let Some(conv) = self.snap.conversations.iter().find(|c| c.id == *cid).cloned()
                else {
                    return Task::none();
                };
                let Some(meta) = self.session.clone() else {
                    return Task::none();
                };
                let my_id = self.snap.user_id.clone();
                let remove = target
                    .reactions
                    .iter()
                    .any(|r| r.user_id == my_id && r.emoji == emoji);
                if let Some(m) = self.messages.iter_mut().find(|m| m.id == target.id) {
                    m.reactions.retain(|r| r.user_id != my_id);
                    if !remove {
                        m.reactions.push(models::ReactionVm {
                            user_id: my_id,
                            emoji: emoji.clone(),
                        });
                    }
                }
                let origin = self.origin.clone();
                let ret = cid.clone();
                return Task::perform(
                    async move {
                        let mut api = ApiClient::new(origin).map_err(|e| e.to_string())?;
                        api.set_token(Some(meta.token));
                        if remove {
                            api.remove_reaction(&target.id)
                                .await
                                .map_err(|e| e.to_string())?;
                        } else {
                            let env = encrypt_reaction(&conv.key_b64, &emoji)
                                .map_err(|e| e.to_string())?;
                            api.react_message(&target.id, &env.ciphertext, &env.nonce)
                                .await
                                .map_err(|e| e.to_string())?;
                        }
                        Ok(())
                    },
                    move |r| Message::MutationDone(ret.clone(), r),
                );
            }
            Message::MutationDone(cid, res) => match res {
                Ok(()) => {
                    return Task::batch(vec![
                        self.load_thread_task(cid, None),
                        self.refresh_task(),
                    ]);
                }
                Err(e) => {
                    self.error = Some(e);
                    return self.load_thread_task(cid, None);
                }
            },
            Message::PickChatImage => {
                return Task::perform(
                    async move {
                        let file = rfd::AsyncFileDialog::new()
                            .add_filter("Images", &["png", "jpg", "jpeg", "webp", "gif"])
                            .pick_file()
                            .await?;
                        let path = file.path().to_path_buf();
                        let name = path
                            .file_name()
                            .map(|s| s.to_string_lossy().to_string())
                            .unwrap_or_else(|| "photo.jpg".to_string());
                        let (mime, _) = ops::guess_mime(&path);
                        let bytes = file.read().await;
                        Some(PendingFile {
                            name,
                            mime: mime.to_string(),
                            kind: "image".to_string(),
                            bytes,
                        })
                    },
                    Message::ChatAttachmentPicked,
                );
            }
            Message::PickChatAttachment => {
                return Task::perform(
                    async move {
                        let file = rfd::AsyncFileDialog::new().pick_file().await?;
                        let path = file.path().to_path_buf();
                        let name = path
                            .file_name()
                            .map(|s| s.to_string_lossy().to_string())
                            .unwrap_or_else(|| "file".to_string());
                        let (mime, kind) = ops::guess_mime(&path);
                        let bytes = file.read().await;
                        Some(PendingFile {
                            name,
                            mime: mime.to_string(),
                            kind: kind.to_string(),
                            bytes,
                        })
                    },
                    Message::ChatAttachmentPicked,
                );
            }
            Message::PickChatVideo => {
                return Task::perform(
                    async move {
                        let file = rfd::AsyncFileDialog::new()
                            .add_filter("Videos", &["mp4", "mov", "webm", "mkv", "m4v", "avi", "3gp", "ogv"])
                            .pick_file()
                            .await?;
                        let path = file.path().to_path_buf();
                        let name = path
                            .file_name()
                            .map(|s| s.to_string_lossy().to_string())
                            .unwrap_or_else(|| "video.mp4".to_string());
                        let (mime, _) = ops::guess_mime(&path);
                        let bytes = file.read().await;
                        Some(PendingFile {
                            name,
                            mime: if mime.starts_with("video/") { mime.to_string() } else { "video/mp4".to_string() },
                            kind: "video".to_string(),
                            bytes,
                        })
                    },
                    Message::ChatAttachmentPicked,
                );
            }
            Message::StartVoiceRecording => {
                match self.voice_recorder.start() {
                    Ok(()) => {
                        self.voice_started = Some(std::time::Instant::now());
                    }
                    Err(e) => {
                        self.voice_started = None;
                        self.error = Some(e);
                    }
                }
                return Task::none();
            }
            Message::CancelVoiceRecording => {
                self.voice_recorder.cancel();
                self.voice_started = None;
                return Task::none();
            }
            Message::StopAndSendVoiceRecording => {
                self.voice_started = None;
                match self.voice_recorder.stop() {
                    Ok(bytes) => {
                        let stamp = std::time::SystemTime::now()
                            .duration_since(std::time::UNIX_EPOCH)
                            .map(|d| d.as_secs())
                            .unwrap_or(0);
                        let att = PendingFile {
                            name: format!("voice_{stamp}.wav"),
                            mime: "audio/wav".to_string(),
                            kind: "voice".to_string(),
                            bytes,
                        };
                        return Task::done(Message::ChatAttachmentPicked(Some(att)));
                    }
                    Err(e) => {
                        self.error = Some(e);
                    }
                }
                return Task::none();
            }
            Message::ChatAttachmentPicked(Some(att)) => {
                if att.bytes.len() > 24 * 1024 * 1024 {
                    self.error = Some("Files must be 24 MB or smaller.".to_string());
                    return Task::none();
                }
                let Route::Thread(cid) = &self.route else {
                    return Task::none();
                };
                let Some(conv) = self.snap.conversations.iter().find(|c| c.id == *cid).cloned()
                else {
                    return Task::none();
                };
                let Some(meta) = self.session.clone() else {
                    return Task::none();
                };
                let temp_id = generate_id();
                let reply_to = self.reply_target.take().map(|r| r.id);
                let optimistic = MessageVm {
                    id: temp_id.clone(),
                    sender_id: Some(self.snap.user_id.clone()),
                    sender_handle: self.snap.handle.clone(),
                    reply_to_id: reply_to.clone(),
                    mine: true,
                    kind: "media".to_string(),
                    text: String::new(),
                    created_at: time_util::now_iso_utc(),
                    delivered_at: None,
                    media_id: (att.kind == "image").then(|| temp_id.clone()),
                    media_name: Some(att.name.clone()),
                    media_kind: Some(att.kind.clone()),
                    media_size: Some(att.bytes.len() as u64),
                    edited: false,
                    deleted: false,
                    pending: true,
                    failed: false,
                    forwarded: false,
                    reactions: Vec::new(),
                };
                if att.kind == "image" {
                    if let Some(h) = try_decode_handle(&att.bytes) {
                        self.media_failed.remove(&temp_id);
                        self.media_handles.insert(temp_id.clone(), h);
                    }
                    self.media_bytes.insert(temp_id.clone(), att.bytes.clone());
                }
                self.media_uploading = self.media_uploading.saturating_add(1);
                self.messages.push(optimistic);
                self.msg_cache.insert(cid.clone(), self.messages.clone());
                self.persist_chat_cache();
                let origin = self.origin.clone();
                let ret = cid.clone();
                let ret_cb = cid.clone();
                let my_id = self.snap.user_id.clone();
                let my_handle = self.snap.handle.clone();
                let fmap: HashMap<String, String> = self
                    .snap
                    .friends
                    .iter()
                    .map(|f| (f.id.clone(), f.handle.clone()))
                    .collect();
                let send_id = temp_id.clone();
                return Task::perform(
                    async move {
                        let (upload_bytes, upload_mime) = if att.kind == "image" {
                            compress_image_if_needed(att.bytes, att.mime)
                        } else {
                            (att.bytes, att.mime)
                        };
                        let mut api = ApiClient::new(origin).map_err(|e| e.to_string())?;
                        api.set_token(Some(meta.token));
                        let enc = encrypt_blob(&conv.key_b64, &upload_bytes)
                            .map_err(|e| e.to_string())?;
                        let mid = api
                            .upload_media(enc, Some(&ret))
                            .await
                            .map_err(|e| e.to_string())?;
                        let env = encrypt_media_message(
                            &conv.key_b64,
                            "",
                            &mid,
                            &att.name,
                            &upload_mime,
                            &att.kind,
                            upload_bytes.len() as u64,
                        )
                        .map_err(|e| e.to_string())?;
                        let raw = api
                            .send_message(
                                &ret,
                                &send_id,
                                &env.ciphertext,
                                &env.nonce,
                                reply_to.as_deref(),
                            )
                            .await
                            .map_err(|e| e.to_string())?;
                        Ok(ops::decode_single_message(
                            raw,
                            &conv.key_b64,
                            &my_id,
                            &my_handle,
                            &fmap,
                        ))
                    },
                    move |res| Message::SendDone(ret_cb, temp_id.clone(), res),
                );
            }
            Message::ChatAttachmentPicked(None) => {}
            Message::SendMessage => {
                let Route::Thread(cid) = &self.route else {
                    return Task::none();
                };
                let body = self.draft_message.trim().to_string();
                if body.is_empty() {
                    return Task::none();
                }
                let Some(conv) = self.snap.conversations.iter().find(|c| c.id == *cid).cloned()
                else {
                    return Task::none();
                };
                let Some(meta) = self.session.clone() else {
                    return Task::none();
                };
                self.draft_message.clear();
                let reply_to = self.reply_target.take().map(|r| r.id);
                let msg_id = generate_id();
                let optimistic = MessageVm {
                    id: msg_id.clone(),
                    sender_id: Some(self.snap.user_id.clone()),
                    sender_handle: self.snap.handle.clone(),
                    reply_to_id: reply_to.clone(),
                    mine: true,
                    kind: "text".to_string(),
                    text: body.clone(),
                    created_at: time_util::now_iso_utc(),
                    delivered_at: None,
                    media_id: None,
                    media_name: None,
                    media_kind: None,
                    media_size: None,
                    edited: false,
                    deleted: false,
                    pending: true,
                    failed: false,
                    forwarded: false,
                    reactions: Vec::new(),
                };
                self.messages.push(optimistic);
                self.msg_cache.insert(cid.clone(), self.messages.clone());
                if let Some(c) = self.snap.conversations.iter_mut().find(|c| c.id == *cid) {
                    c.preview = body.clone();
                }
                self.persist_chat_cache();
                let origin = self.origin.clone();
                let ret = cid.clone();
                let ret_cb = cid.clone();
                let my_id = self.snap.user_id.clone();
                let my_handle = self.snap.handle.clone();
                let fmap: HashMap<String, String> = self
                    .snap
                    .friends
                    .iter()
                    .map(|f| (f.id.clone(), f.handle.clone()))
                    .collect();
                let send_id = msg_id.clone();
                return Task::perform(
                    async move {
                        let mut api = ApiClient::new(origin).map_err(|e| e.to_string())?;
                        api.set_token(Some(meta.token));
                        let env = encrypt_text_message(&conv.key_b64, &body)
                            .map_err(|e| e.to_string())?;
                        let raw = api
                            .send_message(
                                &ret,
                                &send_id,
                                &env.ciphertext,
                                &env.nonce,
                                reply_to.as_deref(),
                            )
                            .await
                            .map_err(|e| e.to_string())?;
                        Ok(ops::decode_single_message(
                            raw,
                            &conv.key_b64,
                            &my_id,
                            &my_handle,
                            &fmap,
                        ))
                    },
                    move |res| Message::SendDone(ret_cb, msg_id.clone(), res),
                );
            }
            Message::RetryMessage(cid, msg) => {
                if msg.kind != "text" || msg.text.trim().is_empty() {
                    return Task::none();
                }
                let Some(conv) = self.snap.conversations.iter().find(|c| c.id == cid).cloned() else {
                    return Task::none();
                };
                let Some(meta) = self.session.clone() else {
                    return Task::none();
                };
                let send_id = msg.id.clone();
                let send_id_cb = send_id.clone();
                let body = msg.text.clone();
                let reply_to = msg.reply_to_id.clone();
                if let Some(existing) = self.messages.iter_mut().find(|m| m.id == send_id) {
                    existing.pending = true;
                    existing.failed = false;
                }
                self.msg_cache.insert(cid.clone(), self.messages.clone());
                self.persist_chat_cache();
                let origin = self.origin.clone();
                let ret = cid.clone();
                let ret_cb = cid.clone();
                let my_id = self.snap.user_id.clone();
                let my_handle = self.snap.handle.clone();
                let fmap: HashMap<String, String> = self
                    .snap
                    .friends
                    .iter()
                    .map(|f| (f.id.clone(), f.handle.clone()))
                    .collect();
                return Task::perform(
                    async move {
                        let mut api = ApiClient::new(origin).map_err(|e| e.to_string())?;
                        api.set_token(Some(meta.token));
                        let env = encrypt_text_message(&conv.key_b64, &body)
                            .map_err(|e| e.to_string())?;
                        let raw = api
                            .send_message(
                                &ret,
                                &send_id,
                                &env.ciphertext,
                                &env.nonce,
                                reply_to.as_deref(),
                            )
                            .await
                            .map_err(|e| e.to_string())?;
                        Ok(ops::decode_single_message(
                            raw,
                            &conv.key_b64,
                            &my_id,
                            &my_handle,
                            &fmap,
                        ))
                    },
                    move |res| Message::SendDone(ret_cb, send_id_cb.clone(), res),
                );
            }
            Message::SendDone(cid, temp_id, res) => {
                self.flushing_outbox = false;
                let was_media = self
                    .messages
                    .iter()
                    .find(|m| m.id == temp_id)
                    .map(|m| m.kind == "media")
                    .unwrap_or(false);
                if was_media {
                    self.media_uploading = self.media_uploading.saturating_sub(1);
                }
                match res {
                    Ok(server_msg) => {
                        self.is_offline = false;
                        self.outbox.retain(|item| item.id != temp_id && item.id != server_msg.id);
                        if let Some(real_mid) = server_msg.media_id.clone() {
                            if let Some(handle) = self.media_handles.get(&temp_id).cloned() {
                                self.media_handles.insert(real_mid.clone(), handle);
                            }
                            if let Some(bytes) = self.media_bytes.get(&temp_id).cloned() {
                                self.media_bytes.insert(real_mid, bytes);
                            }
                        }
                        let mut updated = self.msg_cache.get(&cid).cloned().unwrap_or_else(|| self.messages.clone());
                        if let Some(existing) = updated
                            .iter_mut()
                            .find(|m| m.id == temp_id || m.id == server_msg.id)
                        {
                            *existing = server_msg.clone();
                        } else {
                            updated.push(server_msg.clone());
                        }
                        self.msg_cache.insert(cid.clone(), updated.clone());
                        if self.active_thread_id.as_deref() == Some(cid.as_str()) {
                            self.messages = updated;
                            self.sort_messages();
                        }
                        self.persist_chat_cache();
                        return self.flush_outbox_task();
                    }
                    Err(e) => {
                        self.is_offline = true;
                        let mut failed_text: Option<(String, Option<String>, String)> = None;
                        if let Some(existing) = self.messages.iter_mut().find(|m| m.id == temp_id) {
                            existing.pending = false;
                            existing.failed = true;
                            if existing.kind == "text" && !existing.text.trim().is_empty() {
                                failed_text = Some((
                                    existing.text.clone(),
                                    existing.reply_to_id.clone(),
                                    existing.created_at.clone(),
                                ));
                            }
                        }
                        if let Some((txt, reply_to_id, created_at)) = failed_text {
                            if !self.outbox.iter().any(|x| x.id == temp_id) {
                                self.outbox.push(chat_cache::OutboxItem {
                                    id: temp_id.clone(),
                                    conversation_id: cid.clone(),
                                    text: txt,
                                    reply_to_id,
                                    created_at,
                                });
                            }
                        }
                        self.msg_cache.insert(cid, self.messages.clone());
                        self.persist_chat_cache();
                        self.error = Some(e);
                    }
                }
            }
            Message::FriendHandleInput(v) => self.friend_input = v,
            Message::AddFriend => {
                let handle = self
                    .friend_input
                    .trim()
                    .trim_start_matches('@')
                    .to_lowercase();
                if handle.is_empty() {
                    return Task::none();
                }
                let Some(meta) = self.session.clone() else {
                    return Task::none();
                };
                let origin = self.origin.clone();
                self.friend_input.clear();
                return Task::perform(
                    async move {
                        let mut api = ApiClient::new(origin).map_err(|e| e.to_string())?;
                        api.set_token(Some(meta.token));
                        api.send_friend_request(&handle, "")
                            .await
                            .map_err(|e| e.to_string())?;
                        Ok(format!("Friend request sent to @{handle}."))
                    },
                    Message::ActionDone,
                );
            }
            Message::AcceptRequest(id) => {
                let Some(meta) = self.session.clone() else {
                    return Task::none();
                };
                let origin = self.origin.clone();
                return Task::perform(
                    async move {
                        let mut api = ApiClient::new(origin).map_err(|e| e.to_string())?;
                        api.set_token(Some(meta.token));
                        api.accept_friend_request(&id)
                            .await
                            .map_err(|e| e.to_string())?;
                        Ok("Friend added.".to_string())
                    },
                    Message::ActionDone,
                );
            }
            Message::DeclineRequest(id) => {
                let Some(meta) = self.session.clone() else {
                    return Task::none();
                };
                let origin = self.origin.clone();
                return Task::perform(
                    async move {
                        let mut api = ApiClient::new(origin).map_err(|e| e.to_string())?;
                        api.set_token(Some(meta.token));
                        api.decline_friend_request(&id)
                            .await
                            .map_err(|e| e.to_string())?;
                        Ok("Request declined.".to_string())
                    },
                    Message::ActionDone,
                );
            }
            Message::ToggleInner(fid, inner) => {
                let Some(meta) = self.session.clone() else {
                    return Task::none();
                };
                let origin = self.origin.clone();
                return Task::perform(
                    async move {
                        let mut api = ApiClient::new(origin).map_err(|e| e.to_string())?;
                        api.set_token(Some(meta.token));
                        api.set_inner_circle(&fid, inner)
                            .await
                            .map_err(|e| e.to_string())?;
                        Ok("Inner circle updated.".to_string())
                    },
                    Message::ActionDone,
                );
            }
            Message::RemoveFriend(fid) => {
                let Some(meta) = self.session.clone() else {
                    return Task::none();
                };
                let origin = self.origin.clone();
                return Task::perform(
                    async move {
                        let mut api = ApiClient::new(origin).map_err(|e| e.to_string())?;
                        api.set_token(Some(meta.token));
                        api.remove_friend(&fid).await.map_err(|e| e.to_string())?;
                        Ok("Friend removed.".to_string())
                    },
                    Message::ActionDone,
                );
            }
            Message::BlockUser(uid) => {
                let Some(meta) = self.session.clone() else {
                    return Task::none();
                };
                let origin = self.origin.clone();
                if let Route::UserProfile(ref puid) = self.route {
                    if puid == &uid {
                        self.route = Route::Home;
                    }
                }
                return Task::perform(
                    async move {
                        let mut api = ApiClient::new(origin).map_err(|e| e.to_string())?;
                        api.set_token(Some(meta.token));
                        api.block_user(&uid).await.map_err(|e| e.to_string())?;
                        Ok("Account blocked.".to_string())
                    },
                    Message::ActionDone,
                );
            }
            Message::UnblockUser(uid) => {
                let Some(meta) = self.session.clone() else {
                    return Task::none();
                };
                let origin = self.origin.clone();
                return Task::perform(
                    async move {
                        let mut api = ApiClient::new(origin).map_err(|e| e.to_string())?;
                        api.set_token(Some(meta.token));
                        api.unblock_user(&uid).await.map_err(|e| e.to_string())?;
                        Ok("Account unblocked.".to_string())
                    },
                    Message::ActionDone,
                );
            }
            Message::ShowSafety(f) => {
                if let Some(ring) = self.session.as_ref().and_then(|s| s.key_ring.as_ref()) {
                    if let Ok(digits) = compute_safety_number(
                        &ring.box_public_key,
                        &ring.sign_public_key,
                        &f.pub_box,
                        &f.pub_sign,
                    ) {
                        self.safety_peer = Some((f.handle, digits));
                    }
                }
            }
            Message::CloseSafety => self.safety_peer = None,
            Message::StartDm(f) => {
                if let Some(existing) = self.snap.conversations.iter().find(|c| {
                    c.conv_type == "dm" && c.other_user_id.as_deref() == Some(f.id.as_str())
                }) {
                    let cid = existing.id.clone();
                    self.route = Route::Thread(cid.clone());
                    self.open_thread_state(&cid);
                    return self.load_thread_task(cid, None);
                }
                let Some(meta) = self.session.clone() else {
                    return Task::none();
                };
                let Some(ring) = meta.key_ring else {
                    return Task::none();
                };
                let origin = self.origin.clone();
                return Task::perform(
                    async move {
                        let mut api = ApiClient::new(origin).map_err(|e| e.to_string())?;
                        api.set_token(Some(meta.token));
                        let ck = create_conversation_key();
                        let ws =
                            wrap_key_for(&ck, &ring.box_public_key).map_err(|e| e.to_string())?;
                        let wo = wrap_key_for(&ck, &f.pub_box).map_err(|e| e.to_string())?;
                        let id = api
                            .open_dm(&f.id, &ws, &wo)
                            .await
                            .map_err(|e| e.to_string())?;
                        let convs = api.conversations().await.unwrap_or_default();
                        let readable = convs.iter().find(|c| c.id == id).map(|c| {
                            vesten_core::crypto::unwrap_key_for(
                                &c.wrapped_key,
                                &ring.box_public_key,
                                &ring.box_private_key,
                            )
                            .is_ok()
                        }).unwrap_or(false);
                        if readable {
                            return Ok(id);
                        }
                        let fk = create_conversation_key();
                        let fws = wrap_key_for(&fk, &ring.box_public_key)
                            .map_err(|e| e.to_string())?;
                        let fwo = wrap_key_for(&fk, &f.pub_box).map_err(|e| e.to_string())?;
                        api.open_dm_with_rekey(&f.id, &fws, &fwo, true)
                            .await
                            .map_err(|e| e.to_string())
                    },
                    Message::DmOpened,
                );
            }
            Message::DmOpened(res) => match res {
                Ok(id) => {
                    self.route = Route::Thread(id.clone());
                    self.open_thread_state(&id);
                    return self.refresh_task();
                }
                Err(e) => {
                    self.error = Some(e);
                }
            },
            Message::CrewName(v) => self.crew_name = v,
            Message::CrewNote(v) => self.crew_note = v,
            Message::ToggleCrewFriend(id, on) => {
                if on && !self.crew_selected.contains(&id) {
                    self.crew_selected.push(id);
                } else if !on {
                    self.crew_selected.retain(|x| x != &id);
                }
            }
            Message::SubmitCreateCrew => {
                let Some(meta) = self.session.clone() else {
                    return Task::none();
                };
                let Some(ring) = meta.key_ring else {
                    return Task::none();
                };
                let name = self.crew_name.trim().to_string();
                let note = self.crew_note.trim().to_string();
                let chosen: Vec<FriendVm> = self
                    .snap
                    .friends
                    .iter()
                    .filter(|f| self.crew_selected.contains(&f.id))
                    .cloned()
                    .collect();
                if name.is_empty() || chosen.is_empty() {
                    return Task::none();
                }
                let my_id = self.snap.user_id.clone();
                let origin = self.origin.clone();
                return Task::perform(
                    async move {
                        let mut api = ApiClient::new(origin).map_err(|e| e.to_string())?;
                        api.set_token(Some(meta.token));
                        let ck = create_conversation_key();
                        let env = encrypt_crew_meta(&ck, &DecryptedCrewMeta { name, note })
                            .map_err(|e| e.to_string())?;
                        let mut members = vec![KeyRecipient {
                            user_id: my_id,
                            wrapped_key: wrap_key_for(&ck, &ring.box_public_key)
                                .map_err(|e| e.to_string())?,
                        }];
                        for f in chosen {
                            members.push(KeyRecipient {
                                user_id: f.id,
                                wrapped_key: wrap_key_for(&ck, &f.pub_box)
                                    .map_err(|e| e.to_string())?,
                            });
                        }
                        api.create_crew(&env.ciphertext, &env.nonce, &members)
                            .await
                            .map_err(|e| e.to_string())
                    },
                    Message::DmOpened,
                );
            }
            Message::CrewMetaSave(cid) => {
                let Some(conv) = self.snap.conversations.iter().find(|c| c.id == cid).cloned()
                else {
                    return Task::none();
                };
                let Some(meta) = self.session.clone() else {
                    return Task::none();
                };
                let name = self.crew_name.trim().to_string();
                let note = self.crew_note.trim().to_string();
                let origin = self.origin.clone();
                return Task::perform(
                    async move {
                        let mut api = ApiClient::new(origin).map_err(|e| e.to_string())?;
                        api.set_token(Some(meta.token));
                        let env =
                            encrypt_crew_meta(&conv.key_b64, &DecryptedCrewMeta { name, note })
                                .map_err(|e| e.to_string())?;
                        api.update_crew_meta(&cid, &env.ciphertext, &env.nonce)
                            .await
                            .map_err(|e| e.to_string())?;
                        Ok("Crew updated.".to_string())
                    },
                    Message::ActionDone,
                );
            }
            Message::AddCrewMember(cid, f) => {
                let Some(conv) = self.snap.conversations.iter().find(|c| c.id == cid).cloned()
                else {
                    return Task::none();
                };
                let Some(meta) = self.session.clone() else {
                    return Task::none();
                };
                let origin = self.origin.clone();
                return Task::perform(
                    async move {
                        let mut api = ApiClient::new(origin).map_err(|e| e.to_string())?;
                        api.set_token(Some(meta.token));
                        let wk = wrap_key_for(&conv.key_b64, &f.pub_box)
                            .map_err(|e| e.to_string())?;
                        api.add_crew_member(&cid, &f.id, &wk)
                            .await
                            .map_err(|e| e.to_string())?;
                        Ok("Member added.".to_string())
                    },
                    Message::ActionDone,
                );
            }
            Message::RemoveCrewMember(cid, uid) => {
                let Some(meta) = self.session.clone() else {
                    return Task::none();
                };
                let origin = self.origin.clone();
                return Task::perform(
                    async move {
                        let mut api = ApiClient::new(origin).map_err(|e| e.to_string())?;
                        api.set_token(Some(meta.token));
                        api.remove_crew_member(&cid, &uid)
                            .await
                            .map_err(|e| e.to_string())?;
                        Ok("Member removed.".to_string())
                    },
                    Message::ActionDone,
                );
            }
            Message::TransferCrewOwner(cid, uid) => {
                let Some(meta) = self.session.clone() else {
                    return Task::none();
                };
                let origin = self.origin.clone();
                return Task::perform(
                    async move {
                        let mut api = ApiClient::new(origin).map_err(|e| e.to_string())?;
                        api.set_token(Some(meta.token));
                        api.transfer_crew_owner(&cid, &uid)
                            .await
                            .map_err(|e| e.to_string())?;
                        Ok("Ownership transferred.".to_string())
                    },
                    Message::ActionDone,
                );
            }
            Message::LeaveCrew(cid) => {
                let Some(meta) = self.session.clone() else {
                    return Task::none();
                };
                let origin = self.origin.clone();
                self.crew_drawer_open = false;
                self.route = Route::Chats;
                return Task::perform(
                    async move {
                        let mut api = ApiClient::new(origin).map_err(|e| e.to_string())?;
                        api.set_token(Some(meta.token));
                        api.leave_crew(&cid).await.map_err(|e| e.to_string())?;
                        Ok("Left Crew.".to_string())
                    },
                    Message::ActionDone,
                );
            }
            Message::CreateInvite(cid) => {
                let Some(conv) = self.snap.conversations.iter().find(|c| c.id == cid).cloned()
                else {
                    return Task::none();
                };
                let Some(meta) = self.session.clone() else {
                    return Task::none();
                };
                let origin = self.origin.clone();
                return Task::perform(
                    async move {
                        let mut api = ApiClient::new(origin).map_err(|e| e.to_string())?;
                        api.set_token(Some(meta.token));
                        let wrapped =
                            wrap_crew_invite_key(&conv.key_b64).map_err(|e| e.to_string())?;
                        let created = api
                            .create_crew_invite(&cid, &wrapped.wrapped_key_blob, 10, 168)
                            .await
                            .map_err(|e| e.to_string())?;
                        Ok(format!(
                            "https://vesten.tech/join/{}#{}",
                            created.token, wrapped.link_secret
                        ))
                    },
                    Message::InviteCreated,
                );
            }
            Message::InviteCreated(res) => match res {
                Ok(link) => {
                    self.latest_invite_link = Some(link);
                    if let Some(cid) = self.current_thread_id().map(str::to_string) {
                        return self.load_invites_task(cid);
                    }
                    if let Route::CrewInfo(cid) = &self.route {
                        return self.load_invites_task(cid.clone());
                    }
                }
                Err(e) => {
                    self.error = Some(e);
                }
            },
            Message::InvitesLoaded(res) => {
                if let Ok(v) = res {
                    self.crew_invites = v;
                }
            }
            Message::RevokeInvite(cid, iid) => {
                let Some(meta) = self.session.clone() else {
                    return Task::none();
                };
                let origin = self.origin.clone();
                return Task::perform(
                    async move {
                        let mut api = ApiClient::new(origin).map_err(|e| e.to_string())?;
                        api.set_token(Some(meta.token));
                        api.revoke_crew_invite(&cid, &iid)
                            .await
                            .map_err(|e| e.to_string())?;
                        Ok("Invite revoked.".to_string())
                    },
                    Message::ActionDone,
                );
            }
            Message::InviteLinkInput(v) => self.invite_input = v,
            Message::PreviewInvite => {
                let raw = self.invite_input.trim().to_string();
                let after = raw.split("/join/").last().unwrap_or(&raw).to_string();
                let mut parts = after.split('#');
                let token = parts.next().unwrap_or("").trim().to_string();
                let secret = parts.next().unwrap_or("").trim().to_string();
                if token.is_empty() || secret.is_empty() {
                    self.error = Some("Paste the full invite link including the # key.".to_string());
                    return Task::none();
                }
                let Some(meta) = self.session.clone() else {
                    return Task::none();
                };
                let origin = self.origin.clone();
                return Task::perform(
                    async move {
                        let mut api = ApiClient::new(origin).map_err(|e| e.to_string())?;
                        api.set_token(Some(meta.token));
                        let preview = api
                            .preview_invite(&token)
                            .await
                            .map_err(|e| e.to_string())?;
                        let ck = unwrap_crew_invite_key(&preview.wrapped_key_blob, &secret)
                            .map_err(|e| e.to_string())?;
                        let name = preview
                            .meta
                            .as_ref()
                            .and_then(|m| decrypt_crew_meta(&ck, m).ok())
                            .map(|m| m.name)
                            .unwrap_or_else(|| "Crew".to_string());
                        Ok(InvitePreviewState::Loaded {
                            preview,
                            name,
                            token,
                            secret,
                        })
                    },
                    Message::InvitePreviewed,
                );
            }
            Message::InvitePreviewed(res) => match res {
                Ok(s) => self.invite_preview = Some(s),
                Err(e) => {
                    self.error = Some(e);
                }
            },
            Message::JoinInvite => {
                let Some(InvitePreviewState::Loaded {
                    preview,
                    token,
                    secret,
                    ..
                }) = self.invite_preview.take()
                else {
                    return Task::none();
                };
                let Some(meta) = self.session.clone() else {
                    return Task::none();
                };
                let Some(ring) = meta.key_ring else {
                    return Task::none();
                };
                let origin = self.origin.clone();
                return Task::perform(
                    async move {
                        let mut api = ApiClient::new(origin).map_err(|e| e.to_string())?;
                        api.set_token(Some(meta.token));
                        let ck = unwrap_crew_invite_key(&preview.wrapped_key_blob, &secret)
                            .map_err(|e| e.to_string())?;
                        let ws =
                            wrap_key_for(&ck, &ring.box_public_key).map_err(|e| e.to_string())?;
                        api.join_invite(&token, &ws)
                            .await
                            .map_err(|e| e.to_string())
                    },
                    Message::DmOpened,
                );
            }
            Message::PostKind(k) => self.post_kind = k,
            Message::PostAudience(a) => self.post_audience = a,
            Message::PostCrewId(c) => self.post_crew_id = Some(c),
            Message::PostTtl(h) => self.post_ttl = h,
            Message::PostDraft(v) => self.post_draft = v,
            Message::PickPostPhotos => {
                let limit = 4usize.saturating_sub(self.post_photos.len());
                if limit == 0 {
                    return Task::none();
                }
                return Task::perform(
                    async move {
                        let files = rfd::AsyncFileDialog::new()
                            .add_filter("Images", &["png", "jpg", "jpeg", "webp"])
                            .pick_files()
                            .await
                            .unwrap_or_default();
                        let mut out = Vec::new();
                        for f in files.into_iter().take(limit) {
                            let path = f.path().to_path_buf();
                            let name = path
                                .file_name()
                                .map(|s| s.to_string_lossy().to_string())
                                .unwrap_or_else(|| "photo.jpg".to_string());
                            let (mime, kind) = ops::guess_mime(&path);
                            let bytes = f.read().await;
                            out.push(PendingFile {
                                name,
                                mime: mime.to_string(),
                                kind: kind.to_string(),
                                bytes,
                            });
                        }
                        out
                    },
                    Message::PostPhotosPicked,
                );
            }
            Message::PostPhotosPicked(list) => {
                for p in list {
                    self.post_preview_handles.push(decode_handle(&p.bytes));
                    self.post_photos.push(p);
                }
            }
            Message::ClearPostPhotos => {
                self.post_photos.clear();
                self.post_preview_handles.clear();
            }
            Message::SubmitPost => {
                let body = self.post_draft.trim().to_string();
                let photos = std::mem::take(&mut self.post_photos);
                self.post_preview_handles.clear();
                if body.is_empty() && photos.is_empty() {
                    return Task::none();
                }
                let kind = self.post_kind.clone();
                let audience = self.post_audience.clone();
                let crew_id = if audience == "crew" {
                    self.post_crew_id.clone()
                } else {
                    None
                };
                let ttl = if kind == "ember" {
                    Some(self.post_ttl)
                } else {
                    None
                };
                self.post_draft.clear();
                self.route = Route::Home;
                return self.submit_moment_task(kind, audience, crew_id, ttl, body, photos);
            }
            Message::EmberCaption(v) => self.ember_caption = v,
            Message::EmberAudience(a) => self.ember_audience = a,
            Message::EmberCrewId(c) => self.ember_crew_id = Some(c),
            Message::EmberTtl(h) => self.ember_ttl = h,
            Message::PickEmberPhoto => {
                return Task::perform(
                    async move {
                        let file = rfd::AsyncFileDialog::new()
                            .add_filter("Images", &["png", "jpg", "jpeg", "webp"])
                            .pick_file()
                            .await?;
                        let path = file.path().to_path_buf();
                        let name = path
                            .file_name()
                            .map(|s| s.to_string_lossy().to_string())
                            .unwrap_or_else(|| "ember.jpg".to_string());
                        let (mime, kind) = ops::guess_mime(&path);
                        let bytes = file.read().await;
                        Some(PendingFile {
                            name,
                            mime: mime.to_string(),
                            kind: kind.to_string(),
                            bytes,
                        })
                    },
                    Message::EmberPhotoPicked,
                );
            }
            Message::EmberPhotoPicked(opt) => {
                if let Some(p) = opt {
                    self.ember_preview_handle = Some(decode_handle(&p.bytes));
                    self.ember_photo = Some(p);
                }
            }
            Message::ClearEmberPhoto => {
                self.ember_photo = None;
                self.ember_preview_handle = None;
            }
            Message::SubmitEmber => {
                let caption = self.ember_caption.trim().to_string();
                let photos: Vec<PendingFile> = self.ember_photo.take().into_iter().collect();
                self.ember_preview_handle = None;
                if caption.is_empty() && photos.is_empty() {
                    return Task::none();
                }
                let audience = self.ember_audience.clone();
                let crew_id = if audience == "crew" {
                    self.ember_crew_id.clone()
                } else {
                    None
                };
                let ttl = Some(self.ember_ttl);
                self.ember_caption.clear();
                self.ember_composer_open = false;
                return self.submit_moment_task(
                    "ember".to_string(),
                    audience,
                    crew_id,
                    ttl,
                    caption,
                    photos,
                );
            }
            Message::StartEditMoment(m) => {
                self.edit_moment_draft = m.text.clone();
                self.edit_moment_target = Some(m);
            }
            Message::EditMomentDraft(v) => self.edit_moment_draft = v,
            Message::CancelEditMoment => {
                self.edit_moment_target = None;
                self.edit_moment_draft.clear();
            }
            Message::SubmitEditMoment => {
                let Some(m) = self.edit_moment_target.take() else {
                    return Task::none();
                };
                let Some(meta) = self.session.clone() else {
                    return Task::none();
                };
                let text = self.edit_moment_draft.trim().to_string();
                let origin = self.origin.clone();
                return Task::perform(
                    async move {
                        let mut api = ApiClient::new(origin).map_err(|e| e.to_string())?;
                        api.set_token(Some(meta.token));
                        let atts = m
                            .attachments
                            .into_iter()
                            .map(|a| MomentAttachment {
                                id: a.id,
                                name: a.name,
                                mime: a.mime,
                                size: a.size,
                                kind: a.kind,
                            })
                            .collect();
                        let env = encrypt_moment_content(
                            &m.post_key_b64,
                            &DecryptedMomentContent {
                                text,
                                attachments: atts,
                                audience: Some(m.audience),
                                crew_id: m.crew_id,
                            },
                        )
                        .map_err(|e| e.to_string())?;
                        api.edit_moment(&m.id, &env.ciphertext, &env.nonce)
                            .await
                            .map_err(|e| e.to_string())?;
                        Ok("Moment updated.".to_string())
                    },
                    Message::ActionDone,
                );
            }
            Message::ArchiveMoment(id, archived) => {
                let Some(meta) = self.session.clone() else {
                    return Task::none();
                };
                let origin = self.origin.clone();
                return Task::perform(
                    async move {
                        let mut api = ApiClient::new(origin).map_err(|e| e.to_string())?;
                        api.set_token(Some(meta.token));
                        api.archive_moment(&id, archived)
                            .await
                            .map_err(|e| e.to_string())?;
                        Ok(if archived {
                            "Archived.".to_string()
                        } else {
                            "Restored.".to_string()
                        })
                    },
                    Message::ActionDone,
                );
            }
            Message::DeleteMoment(id) => {
                let Some(meta) = self.session.clone() else {
                    return Task::none();
                };
                self.active_ember_id = None;
                let origin = self.origin.clone();
                return Task::perform(
                    async move {
                        let mut api = ApiClient::new(origin).map_err(|e| e.to_string())?;
                        api.set_token(Some(meta.token));
                        api.delete_moment(&id).await.map_err(|e| e.to_string())?;
                        Ok("Post deleted.".to_string())
                    },
                    Message::ActionDone,
                );
            }
            Message::DeleteComment(mid, cid) => {
                let Some(meta) = self.session.clone() else {
                    return Task::none();
                };
                let origin = self.origin.clone();
                return Task::perform(
                    async move {
                        let mut api = ApiClient::new(origin).map_err(|e| e.to_string())?;
                        api.set_token(Some(meta.token));
                        api.delete_comment(&mid, &cid)
                            .await
                            .map_err(|e| e.to_string())?;
                        Ok("Reply removed.".to_string())
                    },
                    Message::ActionDone,
                );
            }
            Message::ToggleWarm(moment) => {
                let Some(meta) = self.session.clone() else {
                    return Task::none();
                };
                let origin = self.origin.clone();
                if let Some(m) = self.snap.moments.iter_mut().find(|m| m.id == moment.id) {
                    m.warmed_by_me = !m.warmed_by_me;
                }
                return Task::perform(
                    async move {
                        let mut api = ApiClient::new(origin).map_err(|e| e.to_string())?;
                        api.set_token(Some(meta.token));
                        if moment.warmed_by_me {
                            api.unwarm_moment(&moment.id)
                                .await
                                .map_err(|e| e.to_string())?;
                        } else {
                            let env = encrypt_warm_emoji(&moment.post_key_b64, "♥")
                                .map_err(|e| e.to_string())?;
                            api.warm_moment(&moment.id, &env.ciphertext, &env.nonce)
                                .await
                                .map_err(|e| e.to_string())?;
                        }
                        Ok(String::new())
                    },
                    Message::ActionDone,
                );
            }
            Message::CommentToggle(id) => {
                if self.comment_target.as_deref() == Some(id.as_str()) {
                    self.comment_target = None;
                } else {
                    self.comment_target = Some(id);
                    self.comment_draft.clear();
                }
            }
            Message::CommentDraft(v) => self.comment_draft = v,
            Message::SubmitComment(moment) => {
                let text = self.comment_draft.trim().to_string();
                if text.is_empty() {
                    return Task::none();
                }
                let Some(meta) = self.session.clone() else {
                    return Task::none();
                };
                let origin = self.origin.clone();
                self.comment_target = None;
                self.comment_draft.clear();
                return Task::perform(
                    async move {
                        let mut api = ApiClient::new(origin).map_err(|e| e.to_string())?;
                        api.set_token(Some(meta.token));
                        let env = encrypt_comment_text(&moment.post_key_b64, &text)
                            .map_err(|e| e.to_string())?;
                        api.add_moment_comment(
                            &moment.id,
                            &generate_id(),
                            &env.ciphertext,
                            &env.nonce,
                        )
                        .await
                        .map_err(|e| e.to_string())?;
                        Ok(String::new())
                    },
                    Message::ActionDone,
                );
            }
            Message::PlanTitle(v) => self.plan_title = v,
            Message::PlanDate(v) => self.plan_date = v,
            Message::PlanTime(v) => self.plan_time = v,
            Message::PlanLocation(v) => self.plan_location = v,
            Message::PlanNotes(v) => self.plan_notes = v,
            Message::SubmitPlan(cid) => {
                let Some(conv) = self.snap.conversations.iter().find(|c| c.id == cid).cloned()
                else {
                    return Task::none();
                };
                let Some(meta) = self.session.clone() else {
                    return Task::none();
                };
                let starts_at = format!("{}T{}:00Z", self.plan_date.trim(), self.plan_time.trim());
                let title = self.plan_title.trim().to_string();
                let location = self.plan_location.trim().to_string();
                let notes = self.plan_notes.trim().to_string();
                let origin = self.origin.clone();
                self.route = Route::Thread(cid.clone());
                self.open_thread_state(&cid);
                return Task::perform(
                    async move {
                        let mut api = ApiClient::new(origin).map_err(|e| e.to_string())?;
                        api.set_token(Some(meta.token));
                        let p_env = encrypt_plan(
                            &conv.key_b64,
                            &DecryptedPlan {
                                title: title.clone(),
                                starts_at,
                                location,
                                notes,
                            },
                        )
                        .map_err(|e| e.to_string())?;
                        let m_env = encrypt_text_message(&conv.key_b64, &format!("Plan: {title}"))
                            .map_err(|e| e.to_string())?;
                        api.create_plan(
                            &cid,
                            &generate_id(),
                            &generate_id(),
                            &p_env.ciphertext,
                            &p_env.nonce,
                            &m_env.ciphertext,
                            &m_env.nonce,
                        )
                        .await
                        .map_err(|e| e.to_string())?;
                        Ok("Plan added.".to_string())
                    },
                    Message::ActionDone,
                );
            }
            Message::SubmitEditPlan(pid) => {
                let Some(plan) = self.snap.plans.iter().find(|p| p.id == pid).cloned() else {
                    return Task::none();
                };
                let Some(meta) = self.session.clone() else {
                    return Task::none();
                };
                let starts_at = format!("{}T{}:00Z", self.plan_date.trim(), self.plan_time.trim());
                let title = self.plan_title.trim().to_string();
                let location = self.plan_location.trim().to_string();
                let notes = self.plan_notes.trim().to_string();
                let origin = self.origin.clone();
                self.route = Route::Plans;
                return Task::perform(
                    async move {
                        let mut api = ApiClient::new(origin).map_err(|e| e.to_string())?;
                        api.set_token(Some(meta.token));
                        let env = encrypt_plan(
                            &plan.conv_key_b64,
                            &DecryptedPlan {
                                title,
                                starts_at,
                                location,
                                notes,
                            },
                        )
                        .map_err(|e| e.to_string())?;
                        api.update_plan(&pid, &env.ciphertext, &env.nonce)
                            .await
                            .map_err(|e| e.to_string())?;
                        Ok("Plan updated.".to_string())
                    },
                    Message::ActionDone,
                );
            }
            Message::ExportPlanIcs(plan) => {
                let ics = build_plan_ics(
                    &plan.id,
                    &plan.title,
                    &plan.starts_at,
                    &plan.location,
                    &plan.notes,
                    &plan.conv_title,
                );
                return Task::perform(
                    async move {
                        let Some(dest) = rfd::AsyncFileDialog::new()
                            .set_file_name("plan.ics")
                            .save_file()
                            .await
                        else {
                            return Ok(String::new());
                        };
                        std::fs::write(dest.path(), ics).map_err(|e| e.to_string())?;
                        Ok("Calendar file saved.".to_string())
                    },
                    Message::ActionDone,
                );
            }
            Message::RsvpPlan(plan, status) => {
                let Some(meta) = self.session.clone() else {
                    return Task::none();
                };
                let origin = self.origin.clone();
                return Task::perform(
                    async move {
                        let mut api = ApiClient::new(origin).map_err(|e| e.to_string())?;
                        api.set_token(Some(meta.token));
                        let env =
                            encrypt_rsvp(&plan.conv_key_b64, &status).map_err(|e| e.to_string())?;
                        api.rsvp_plan(&plan.id, &env.ciphertext, &env.nonce)
                            .await
                            .map_err(|e| e.to_string())?;
                        Ok(String::new())
                    },
                    Message::ActionDone,
                );
            }
            Message::EditName(v) => self.edit_name = v,
            Message::EditBio(v) => self.edit_bio = v,
            Message::EditStatus(v) => self.edit_status = v,
            Message::SaveProfile => {
                let Some(meta) = self.session.clone() else {
                    return Task::none();
                };
                let Some(ring) = meta.key_ring else {
                    return Task::none();
                };
                let profile = ProfileData {
                    display_name: self.edit_name.trim().to_string(),
                    bio: self.edit_bio.trim().to_string(),
                    status: self.edit_status.trim().to_string(),
                };
                let origin = self.origin.clone();
                return Task::perform(
                    async move {
                        let mut api = ApiClient::new(origin).map_err(|e| e.to_string())?;
                        api.set_token(Some(meta.token));
                        let env = encrypt_profile(&ring.profile_key, &profile)
                            .map_err(|e| e.to_string())?;
                        api.update_profile(&env.ciphertext, &env.nonce)
                            .await
                            .map_err(|e| e.to_string())?;
                        Ok("Profile saved.".to_string())
                    },
                    Message::ActionDone,
                );
            }
            Message::PickAvatar => {
                return Task::perform(
                    async move {
                        let file = rfd::AsyncFileDialog::new()
                            .add_filter("Images", &["png", "jpg", "jpeg", "webp"])
                            .pick_file()
                            .await?;
                        Some(file.read().await)
                    },
                    Message::AvatarPicked,
                );
            }
            Message::AvatarPicked(Some(bytes)) => {
                let Some(meta) = self.session.clone() else {
                    return Task::none();
                };
                let Some(ring) = meta.key_ring else {
                    return Task::none();
                };
                self.avatar_handles.remove(&meta.user_id);
                let origin = self.origin.clone();
                return Task::perform(
                    async move {
                        let mut api = ApiClient::new(origin).map_err(|e| e.to_string())?;
                        api.set_token(Some(meta.token));
                        let enc =
                            encrypt_blob(&ring.profile_key, &bytes).map_err(|e| e.to_string())?;
                        let mid = api.upload_media(enc, None).await.map_err(|e| e.to_string())?;
                        api.set_avatar(&mid).await.map_err(|e| e.to_string())?;
                        Ok("Avatar updated.".to_string())
                    },
                    Message::ActionDone,
                );
            }
            Message::AvatarPicked(None) => {}
            Message::RemoveAvatar => {
                let Some(meta) = self.session.clone() else {
                    return Task::none();
                };
                self.avatar_handles.remove(&meta.user_id);
                let origin = self.origin.clone();
                return Task::perform(
                    async move {
                        let mut api = ApiClient::new(origin).map_err(|e| e.to_string())?;
                        api.set_token(Some(meta.token));
                        api.remove_avatar().await.map_err(|e| e.to_string())?;
                        Ok("Avatar removed.".to_string())
                    },
                    Message::ActionDone,
                );
            }
            Message::HandleDraft(v) => self.handle_draft = v,
            Message::SaveHandle => {
                let Some(meta) = self.session.clone() else {
                    return Task::none();
                };
                let h = self
                    .handle_draft
                    .trim()
                    .trim_start_matches('@')
                    .to_lowercase();
                let origin = self.origin.clone();
                return Task::perform(
                    async move {
                        let mut api = ApiClient::new(origin).map_err(|e| e.to_string())?;
                        api.set_token(Some(meta.token));
                        let updated = api.change_handle(&h).await.map_err(|e| e.to_string())?;
                        Ok(format!("Handle updated to @{updated}."))
                    },
                    Message::ActionDone,
                );
            }
            Message::ToggleDiscoverable(v) => return self.save_setting(Some(v), None, None),
            Message::TogglePresence(v) => return self.save_setting(None, Some(v), None),
            Message::ToggleTyping(v) => return self.save_setting(None, None, Some(v)),
            Message::ToggleKeepInBackground(v) => {
                self.keep_in_background = v;
                self.persist_prefs();
            }
            Message::ToggleAutostart(v) => {
                match autostart::set_enabled(v) {
                    Ok(()) => {
                        self.autostart_enabled = v;
                        let mut prefs = store::load_prefs();
                        prefs.autostart_enabled = v;
                        let _ = store::save_prefs(&prefs);
                        self.notice = Some(if v {
                            "Launch on startup enabled.".to_string()
                        } else {
                            "Launch on startup disabled.".to_string()
                        });
                    }
                    Err(e) => self.error = Some(e),
                }
            }
            Message::SwitchAccount(handle) => {
                self.auth_handle = handle;
                self.auth_tab = 0;
                return self.update(Message::SignOut);
            }
            Message::RemoveSavedAccount(id) => {
                store::remove_account_slot(&id);
                self.saved_accounts = store::load_prefs().saved_accounts;
            }
            Message::OpenUrl(url) => {
                if let Some(normalized) = normalize_http_url(&url) {
                    let _ = open::that(normalized);
                }
            }
            Message::CopyText(value, notice) => {
                if !value.is_empty() {
                    self.notice = Some(notice);
                    return iced::clipboard::write(value);
                }
            }
            Message::SaveFile(cid, mid, name) => {
                let Some(meta) = self.session.clone() else {
                    return Task::none();
                };
                let conv_opt = self.snap.conversations.iter().find(|c| c.id == cid).cloned();
                let cached_bytes = self.media_bytes.get(&mid).cloned();
                let origin = self.origin.clone();
                let safe_name = std::path::Path::new(&name)
                    .file_name()
                    .and_then(|s| s.to_str())
                    .filter(|s| !s.is_empty())
                    .unwrap_or("vesten-file")
                    .to_string();
                return Task::perform(
                    async move {
                        let bytes = if let Some(raw) = cached_bytes {
                            raw
                        } else {
                            let conv = conv_opt.ok_or_else(|| "Conversation unavailable.".to_string())?;
                            let mut api = ApiClient::new(origin).map_err(|e| e.to_string())?;
                            api.set_token(Some(meta.token));
                            let enc = api.download_media(&mid).await.map_err(|e| e.to_string())?;
                            vesten_core::crypto::decrypt_blob(&conv.key_b64, &enc)
                                .map_err(|e| e.to_string())?
                        };
                        let mut dialog = rfd::AsyncFileDialog::new().set_file_name(&safe_name);
                        if let Some(dl) = dirs::download_dir() {
                            dialog = dialog.set_directory(dl);
                        }
                        let Some(dest) = dialog.save_file().await else {
                            return Ok(String::new());
                        };
                        std::fs::write(dest.path(), &bytes).map_err(|e| e.to_string())?;
                        Ok(format!("Saved {safe_name}."))
                    },
                    Message::ActionDone,
                );
            }
            Message::SaveImage(cid, mid, name) => {
                let Some(meta) = self.session.clone() else {
                    return Task::none();
                };
                let conv_opt = self.snap.conversations.iter().find(|c| c.id == cid).cloned();
                let cached_bytes = self.media_bytes.get(&mid).cloned();
                let origin = self.origin.clone();
                let safe_name = std::path::Path::new(&name)
                    .file_name()
                    .and_then(|s| s.to_str())
                    .filter(|s| !s.is_empty())
                    .unwrap_or("vesten-photo.jpg")
                    .to_string();
                return Task::perform(
                    async move {
                        let bytes = if let Some(raw) = cached_bytes {
                            raw
                        } else {
                            let conv = conv_opt.ok_or_else(|| "Conversation unavailable.".to_string())?;
                            let mut api = ApiClient::new(origin).map_err(|e| e.to_string())?;
                            api.set_token(Some(meta.token));
                            let enc = api.download_media(&mid).await.map_err(|e| e.to_string())?;
                            vesten_core::crypto::decrypt_blob(&conv.key_b64, &enc)
                                .map_err(|e| e.to_string())?
                        };
                        let mut dialog = rfd::AsyncFileDialog::new().set_file_name(&safe_name);
                        if let Some(pics) = dirs::picture_dir() {
                            dialog = dialog.set_directory(pics);
                        }
                        let Some(dest) = dialog.save_file().await else {
                            return Ok(String::new());
                        };
                        std::fs::write(dest.path(), &bytes).map_err(|e| e.to_string())?;
                        Ok(format!("Saved {safe_name}."))
                    },
                    Message::ActionDone,
                );
            }
            Message::OpenMediaExternal(cid, mid, name) => {
                let Some(meta) = self.session.clone() else {
                    return Task::none();
                };
                let Some(conv) = self.snap.conversations.iter().find(|c| c.id == cid).cloned() else {
                    return Task::none();
                };
                let origin = self.origin.clone();
                return Task::perform(
                    async move {
                        let mut api = ApiClient::new(origin).map_err(|e| e.to_string())?;
                        api.set_token(Some(meta.token));
                        let enc = api.download_media(&mid).await.map_err(|e| e.to_string())?;
                        let bytes = vesten_core::crypto::decrypt_blob(&conv.key_b64, &enc)
                            .map_err(|e| e.to_string())?;
                        let ext = std::path::Path::new(&name)
                            .extension()
                            .and_then(|e| e.to_str())
                            .unwrap_or("bin");
                        let path = std::env::temp_dir().join(format!("vesten-{mid}.{ext}"));
                        std::fs::write(&path, &bytes).map_err(|e| e.to_string())?;
                        let _ = open::that(&path);
                        Ok("Opened media in default player.".to_string())
                    },
                    Message::ActionDone,
                );
            }
            Message::PickAndSendSticker(cid) => {
                let Some(meta) = self.session.clone() else {
                    return Task::none();
                };
                let Some(conv) = self.snap.conversations.iter().find(|c| c.id == cid).cloned() else {
                    return Task::none();
                };
                let origin = self.origin.clone();
                let picked = rfd::FileDialog::new()
                    .add_filter("Images", &["png", "jpg", "jpeg", "webp"])
                    .pick_file();
                let Some(path) = picked else {
                    return Task::none();
                };
                let raw = match std::fs::read(&path) {
                    Ok(b) => b,
                    Err(e) => {
                        self.error = Some(e.to_string());
                        return Task::none();
                    }
                };
                let sticker_png = match sticker_maker::build_sticker_png(
                    &raw,
                    sticker_maker::StickerShape::Circle,
                    true,
                    true,
                ) {
                    Ok(b) => b,
                    Err(e) => {
                        self.error = Some(e);
                        return Task::none();
                    }
                };
                return Task::perform(
                    async move {
                        let mut api = ApiClient::new(origin).map_err(|e| e.to_string())?;
                        api.set_token(Some(meta.token));
                        let enc = encrypt_blob(&conv.key_b64, &sticker_png)
                            .map_err(|e| e.to_string())?;
                        let media_id = api
                            .upload_media(enc, Some(&cid))
                            .await
                            .map_err(|e| e.to_string())?;
                        let env = encrypt_media_message(
                            &conv.key_b64,
                            "",
                            &media_id,
                            "Sticker",
                            "image/png",
                            "sticker",
                            sticker_png.len() as u64,
                        )
                        .map_err(|e| e.to_string())?;
                        let msg_id = generate_id();
                        api.send_message(&cid, &msg_id, &env.ciphertext, &env.nonce, None)
                            .await
                            .map_err(|e| e.to_string())?;
                        Ok("Sticker sent.".to_string())
                    },
                    Message::ActionDone,
                );
            }
            Message::SetDisappearTimer(cid, secs) => {
                let Some(meta) = self.session.clone() else {
                    return Task::none();
                };
                if let Some(c) = self.snap.conversations.iter_mut().find(|c| c.id == cid) {
                    c.disappear_seconds = secs;
                }
                let origin = self.origin.clone();
                return Task::perform(
                    async move {
                        let mut api = ApiClient::new(origin).map_err(|e| e.to_string())?;
                        api.set_token(Some(meta.token));
                        api.update_conversation_settings(&cid, secs)
                            .await
                            .map_err(|e| e.to_string())?;
                        Ok(if secs == 0 {
                            "Disappearing messages turned off.".to_string()
                        } else {
                            "Disappearing timer updated.".to_string()
                        })
                    },
                    Message::ActionDone,
                );
            }
            Message::TogglePinMessage(cid, mid) => {
                let Some(meta) = self.session.clone() else {
                    return Task::none();
                };
                if let Some(c) = self.snap.conversations.iter_mut().find(|c| c.id == cid) {
                    c.pinned_message_id = mid.clone();
                }
                let origin = self.origin.clone();
                return Task::perform(
                    async move {
                        let mut api = ApiClient::new(origin).map_err(|e| e.to_string())?;
                        api.set_token(Some(meta.token));
                        api.pin_message(&cid, mid.as_deref())
                            .await
                            .map_err(|e| e.to_string())?;
                        Ok(if mid.is_some() {
                            "Message pinned.".to_string()
                        } else {
                            "Message unpinned.".to_string()
                        })
                    },
                    Message::ActionDone,
                );
            }
            Message::ToggleChatReadReceipts(cid, enabled) => {
                let Some(meta) = self.session.clone() else {
                    return Task::none();
                };
                if let Some(c) = self.snap.conversations.iter_mut().find(|c| c.id == cid) {
                    c.my_read_receipts_enabled = enabled;
                }
                let origin = self.origin.clone();
                return Task::perform(
                    async move {
                        let mut api = ApiClient::new(origin).map_err(|e| e.to_string())?;
                        api.set_token(Some(meta.token));
                        api.update_conversation_privacy(&cid, Some(enabled), None, None)
                            .await
                            .map_err(|e| e.to_string())?;
                        Ok("Read receipt setting saved.".to_string())
                    },
                    Message::ActionDone,
                );
            }
            Message::ToggleChatTypingVisible(cid, enabled) => {
                let Some(meta) = self.session.clone() else {
                    return Task::none();
                };
                if let Some(c) = self.snap.conversations.iter_mut().find(|c| c.id == cid) {
                    c.my_typing_visible = enabled;
                }
                let origin = self.origin.clone();
                return Task::perform(
                    async move {
                        let mut api = ApiClient::new(origin).map_err(|e| e.to_string())?;
                        api.set_token(Some(meta.token));
                        api.update_conversation_privacy(&cid, None, Some(enabled), None)
                            .await
                            .map_err(|e| e.to_string())?;
                        Ok("Typing visibility setting saved.".to_string())
                    },
                    Message::ActionDone,
                );
            }
            Message::StartForwardMessage(m) => {
                self.forward_msg = m;
            }
            Message::ForwardMessageTo(target_cid, msg) => {
                let Some(meta) = self.session.clone() else {
                    return Task::none();
                };
                let Some(target) = self.snap.conversations.iter().find(|c| c.id == target_cid).cloned() else {
                    return Task::none();
                };
                self.forward_msg = None;
                let origin = self.origin.clone();
                return Task::perform(
                    async move {
                        let mut api = ApiClient::new(origin).map_err(|e| e.to_string())?;
                        api.set_token(Some(meta.token));
                        let env = encrypt_text_message(&target.key_b64, &msg.text)
                            .map_err(|e| e.to_string())?;
                        let id = generate_id();
                        api.send_message_forwarded(&target_cid, &id, &env.ciphertext, &env.nonce, true)
                            .await
                            .map_err(|e| e.to_string())?;
                        Ok("Message forwarded.".to_string())
                    },
                    Message::ActionDone,
                );
            }
            Message::StartQrLogin => {
                let ring = create_key_ring();
                self.qr_public_box = Some(ring.box_public_key.clone());
                self.qr_secret_box = Some(ring.box_private_key.clone());
                let pub_box = ring.box_public_key;
                let origin = self.origin.clone();
                return Task::perform(
                    async move {
                        let api = ApiClient::new(origin).map_err(|e| e.to_string())?;
                        api.qr_start(&pub_box, "Vesten Desktop")
                            .await
                            .map_err(|e| e.to_string())
                    },
                    Message::QrLoginStarted,
                );
            }
            Message::QrLoginStarted(res) => match res {
                Ok(started) => {
                    self.qr_code_text = Some(started.code);
                    self.qr_poll_token = Some(started.poll_token.clone());
                    let origin = self.origin.clone();
                    let poll_tok = started.poll_token;
                    return Task::perform(
                        async move {
                            tokio::time::sleep(Duration::from_secs(2)).await;
                            let api = ApiClient::new(origin).map_err(|e| e.to_string())?;
                            api.qr_status(&poll_tok).await.map_err(|e| e.to_string())
                        },
                        Message::QrLoginPolled,
                    );
                }
                Err(e) => {
                    self.error = Some(e);
                }
            },
            Message::QrLoginPolled(res) => match res {
                Ok(st) if st.status == "approved" => {
                    if let (Some(tok), Some(user), Some(sealed), Some(pk), Some(sk)) = (
                        st.token,
                        st.user,
                        st.sealed_keyring,
                        self.qr_public_box.clone(),
                        self.qr_secret_box.clone(),
                    ) {
                        if let Ok(env_val) = serde_json::from_str::<serde_json::Value>(&sealed) {
                            if let (Some(wk), Some(n), Some(c)) = (
                                env_val.get("k").and_then(|v| v.as_str()),
                                env_val.get("n").and_then(|v| v.as_str()),
                                env_val.get("c").and_then(|v| v.as_str()),
                            ) {
                                if let Ok(temp_k) = vesten_core::crypto::unwrap_key_for(wk, &pk, &sk) {
                                    if let Ok(raw) = vesten_core::crypto::decrypt_with_key(
                                        &temp_k,
                                        &vesten_core::crypto::CipherEnvelope {
                                            ciphertext: c.to_string(),
                                            nonce: n.to_string(),
                                        },
                                    ) {
                                        if let Ok(ring) =
                                            serde_json::from_str::<vesten_core::crypto::KeyRing>(&raw)
                                        {
                                            let meta = store::SessionMeta {
                                                user_id: user.id,
                                                handle: user.handle,
                                                token: tok,
                                                key_ring: Some(ring),
                                            };
                                            return self.update(Message::AuthDone(Ok((
                                                meta,
                                                Vec::new(),
                                                None,
                                            ))));
                                        }
                                    }
                                }
                            }
                        }
                    }
                    self.error = Some("Pairing payload could not be unlocked.".to_string());
                }
                Ok(st) if st.status == "pending" => {
                    if let Some(poll_tok) = self.qr_poll_token.clone() {
                        let origin = self.origin.clone();
                        return Task::perform(
                            async move {
                                tokio::time::sleep(Duration::from_secs(2)).await;
                                let api = ApiClient::new(origin).map_err(|e| e.to_string())?;
                                api.qr_status(&poll_tok).await.map_err(|e| e.to_string())
                            },
                            Message::QrLoginPolled,
                        );
                    }
                }
                Ok(_) => {
                    self.qr_code_text = None;
                    self.qr_poll_token = None;
                }
                Err(_) => {
                    self.qr_code_text = None;
                    self.qr_poll_token = None;
                }
            },
            Message::SetChatThemePreset(cid, out_hex, in_hex, bg_hex) => {
                let entry = self.chat_themes.entry(cid).or_default();
                entry.outgoing = out_hex;
                entry.incoming = in_hex;
                entry.bg = bg_hex;
                self.persist_prefs();
            }
            Message::SetChatThemeRadius(cid, r) => {
                self.chat_themes.entry(cid).or_default().radius = Some(r);
                self.persist_prefs();
            }
            Message::SetChatThemeFontSize(cid, sz) => {
                self.chat_themes.entry(cid).or_default().font_size = Some(sz);
                self.persist_prefs();
            }
            Message::ResetChatTheme(cid) => {
                self.chat_themes.remove(&cid);
                self.persist_prefs();
            }
            Message::ReportUser(target_id, reason) => {
                let Some(meta) = self.session.clone() else {
                    return Task::none();
                };
                let origin = self.origin.clone();
                return Task::perform(
                    async move {
                        let client = reqwest::Client::new();
                        let url = format!("{}/api/reports", origin.trim_end_matches('/'));
                        let res = client
                            .post(url)
                            .bearer_auth(meta.token)
                            .json(&serde_json::json!({
                                "targetUserId": target_id,
                                "reason": reason,
                                "details": ""
                            }))
                            .send()
                            .await
                            .map_err(|e| e.to_string())?;
                        if !res.status().is_success() {
                            return Err("Could not submit report.".to_string());
                        }
                        Ok("Report submitted.".to_string())
                    },
                    Message::ActionDone,
                );
            }
            Message::WindowCloseRequested(id) => {
                if self.keep_in_background {
                    if tray::is_active() {
                        return iced::window::set_mode(id, iced::window::Mode::Hidden);
                    }
                    return iced::window::minimize(id, true);
                }
                return iced::exit();
            }
            Message::TrayTick => {
                if let Some(action) = tray::poll() {
                    match action {
                        tray::TrayAction::Show => {
                            return iced::window::latest().and_then(|id| {
                                Task::batch(vec![
                                    iced::window::set_mode(id, iced::window::Mode::Windowed),
                                    iced::window::minimize(id, false),
                                    iced::window::gain_focus(id),
                                ])
                            });
                        }
                        tray::TrayAction::Quit => return iced::exit(),
                    }
                }
            }
            Message::StepUpPass(v) => self.step_up_pass = v,
            Message::SubmitStepUp => {
                let Some(meta) = self.session.clone() else {
                    return Task::none();
                };
                let handle = self.snap.handle.clone();
                let pass = self.step_up_pass.clone();
                let origin = self.origin.clone();
                self.step_up_pass.clear();
                return Task::perform(
                    async move {
                        let mut api = ApiClient::new(origin).map_err(|e| e.to_string())?;
                        api.set_token(Some(meta.token));
                        let salt = api.prelogin(&handle).await.map_err(|e| e.to_string())?;
                        let d = derive_master(&pass, &salt).map_err(|e| e.to_string())?;
                        api.step_up(&d.auth_key).await.map_err(|e| e.to_string())?;
                        Ok("Password confirmed.".to_string())
                    },
                    Message::ActionDone,
                );
            }
            Message::NewPassDraft(v) => self.new_pass_draft = v,
            Message::SubmitChangePass => {
                let Some(meta) = self.session.clone() else {
                    return Task::none();
                };
                let Some(ring) = meta.key_ring else {
                    return Task::none();
                };
                let new_pass = self.new_pass_draft.clone();
                let origin = self.origin.clone();
                self.new_pass_draft.clear();
                return Task::perform(
                    async move {
                        let mut api = ApiClient::new(origin).map_err(|e| e.to_string())?;
                        api.set_token(Some(meta.token));
                        let salt = new_salt();
                        let d = derive_master(&new_pass, &salt).map_err(|e| e.to_string())?;
                        let backup = wrap_key_ring(&ring, &d.wrap_key).map_err(|e| e.to_string())?;
                        api.change_password(&d.auth_key, &salt, &backup)
                            .await
                            .map_err(|e| e.to_string())?;
                        Ok("Password updated.".to_string())
                    },
                    Message::ActionDone,
                );
            }
            Message::SubmitRegenCodes => {
                let Some(meta) = self.session.clone() else {
                    return Task::none();
                };
                let Some(ring) = meta.key_ring else {
                    return Task::none();
                };
                let origin = self.origin.clone();
                return Task::perform(
                    async move {
                        let mut api = ApiClient::new(origin).map_err(|e| e.to_string())?;
                        api.set_token(Some(meta.token));
                        let kit = generate_recovery_kit(&ring).map_err(|e| e.to_string())?;
                        api.regenerate_recovery_codes(&kit.entries)
                            .await
                            .map_err(|e| e.to_string())?;
                        Ok(kit.codes)
                    },
                    Message::CodesRegenerated,
                );
            }
            Message::CodesRegenerated(res) => match res {
                Ok(codes) => self.recovery_codes = codes,
                Err(e) => {
                    self.error = Some(e);
                }
            },
            Message::EmailDraft(v) => {
                self.email_draft = v;
                self.email_error = None;
            }
            Message::EmailCodeDraft(v) => {
                self.email_code_draft = v;
                self.email_error = None;
            }
            Message::SubmitAddEmail => {
                if self.email_busy {
                    return Task::none();
                }
                let Some(meta) = self.session.clone() else {
                    return Task::none();
                };
                if !self.snap.step_up {
                    self.email_error = Some("Confirm your password in Security above before adding an email.".to_string());
                    self.email_notice = None;
                    return Task::none();
                }
                let addr = self.email_draft.trim().to_string();
                if addr.is_empty() || !addr.contains('@') || !addr.contains('.') {
                    self.email_error = Some("Enter a valid email address.".to_string());
                    self.email_notice = None;
                    return Task::none();
                }
                let origin = self.origin.clone();
                self.email_busy = true;
                self.email_error = None;
                self.email_notice = None;
                return Task::perform(
                    async move {
                        let mut api = ApiClient::new(origin).map_err(|e| e.to_string())?;
                        api.set_token(Some(meta.token));
                        api.add_email(&addr).await.map_err(|e| e.to_string())?;
                        Ok("Verification code sent. Check your inbox.".to_string())
                    },
                    Message::EmailAdded,
                );
            }
            Message::EmailAdded(res) => {
                self.email_busy = false;
                match res {
                    Ok(msg) => {
                        self.email_draft.clear();
                        self.email_notice = Some(msg.clone());
                        self.notice = Some(msg);
                        return self.load_security_task();
                    }
                    Err(e) => {
                        self.email_error = Some(e);
                    }
                }
            }
            Message::SubmitVerifyEmail => {
                if self.email_busy {
                    return Task::none();
                }
                let Some(meta) = self.session.clone() else {
                    return Task::none();
                };
                let code = self.email_code_draft.trim().to_string();
                if code.len() != 6 || !code.chars().all(|c| c.is_ascii_digit()) {
                    self.email_error = Some("Enter the 6 digit code from your email.".to_string());
                    self.email_notice = None;
                    return Task::none();
                }
                let origin = self.origin.clone();
                self.email_busy = true;
                self.email_error = None;
                self.email_notice = None;
                return Task::perform(
                    async move {
                        let mut api = ApiClient::new(origin).map_err(|e| e.to_string())?;
                        api.set_token(Some(meta.token));
                        api.verify_email_code(&code)
                            .await
                            .map_err(|e| e.to_string())?;
                        Ok("Email verified.".to_string())
                    },
                    Message::EmailVerified,
                );
            }
            Message::EmailVerified(res) => {
                self.email_busy = false;
                match res {
                    Ok(msg) => {
                        self.email_code_draft.clear();
                        self.email_notice = Some(msg.clone());
                        self.notice = Some(msg);
                        return self.load_security_task();
                    }
                    Err(e) => {
                        self.email_error = Some(e);
                    }
                }
            }
            Message::SubmitRemoveEmail => {
                let Some(meta) = self.session.clone() else {
                    return Task::none();
                };
                let origin = self.origin.clone();
                return Task::perform(
                    async move {
                        let mut api = ApiClient::new(origin).map_err(|e| e.to_string())?;
                        api.set_token(Some(meta.token));
                        api.remove_email().await.map_err(|e| e.to_string())?;
                        Ok("Email removed.".to_string())
                    },
                    Message::ActionDone,
                );
            }
            Message::RevokeSession(sid) => {
                let Some(meta) = self.session.clone() else {
                    return Task::none();
                };
                let origin = self.origin.clone();
                return Task::perform(
                    async move {
                        let mut api = ApiClient::new(origin).map_err(|e| e.to_string())?;
                        api.set_token(Some(meta.token));
                        api.revoke_session(&sid).await.map_err(|e| e.to_string())?;
                        Ok("Session revoked.".to_string())
                    },
                    Message::ActionDone,
                );
            }
            Message::RevokeOthers => {
                let Some(meta) = self.session.clone() else {
                    return Task::none();
                };
                let origin = self.origin.clone();
                return Task::perform(
                    async move {
                        let mut api = ApiClient::new(origin).map_err(|e| e.to_string())?;
                        api.set_token(Some(meta.token));
                        api.revoke_other_sessions()
                            .await
                            .map_err(|e| e.to_string())?;
                        Ok("Other sessions signed out.".to_string())
                    },
                    Message::ActionDone,
                );
            }
            Message::ExportData => {
                let Some(meta) = self.session.clone() else {
                    return Task::none();
                };
                let origin = self.origin.clone();
                return Task::perform(
                    async move {
                        let mut api = ApiClient::new(origin).map_err(|e| e.to_string())?;
                        api.set_token(Some(meta.token));
                        let data = api.export_data().await.map_err(|e| e.to_string())?;
                        let Some(dest) = rfd::AsyncFileDialog::new()
                            .set_file_name("vesten-export.json")
                            .save_file()
                            .await
                        else {
                            return Ok(String::new());
                        };
                        std::fs::write(dest.path(), data).map_err(|e| e.to_string())?;
                        Ok("Encrypted export saved.".to_string())
                    },
                    Message::ActionDone,
                );
            }
            Message::DeleteConfirmDraft(v) => self.delete_confirm = v,
            Message::SubmitDeleteAccount => {
                let Some(meta) = self.session.clone() else {
                    return Task::none();
                };
                let confirm = self
                    .delete_confirm
                    .trim()
                    .trim_start_matches('@')
                    .to_lowercase();
                let origin = self.origin.clone();
                return Task::perform(
                    async move {
                        let mut api = ApiClient::new(origin).map_err(|e| e.to_string())?;
                        api.set_token(Some(meta.token));
                        api.delete_account(&confirm)
                            .await
                            .map_err(|e| e.to_string())?;
                        Ok("Account deleted.".to_string())
                    },
                    Message::ActionDone,
                );
            }
            Message::MarkAllRead => {
                let Some(meta) = self.session.clone() else {
                    return Task::none();
                };
                let origin = self.origin.clone();
                return Task::perform(
                    async move {
                        let mut api = ApiClient::new(origin).map_err(|e| e.to_string())?;
                        api.set_token(Some(meta.token));
                        api.mark_notifications_read()
                            .await
                            .map_err(|e| e.to_string())?;
                        Ok("Marked as read.".to_string())
                    },
                    Message::ActionDone,
                );
            }
            Message::PinInput(val) => {
                self.pin_input = val.chars().filter(|c| c.is_ascii_digit()).take(6).collect();
                self.pin_error = None;
            }
            Message::UnlockPin => match store::verify_pin(&self.pin_input) {
                Ok(true) => {
                    self.pin_locked = false;
                    self.pin_input.clear();
                    self.pin_error = None;
                }
                Ok(false) => {
                    self.pin_input.clear();
                    self.pin_error = Some("Incorrect PIN. Try again.".to_string());
                }
                Err(_) => {
                    self.pin_locked = false;
                    self.pin_enabled = false;
                    self.pin_input.clear();
                    self.pin_error = Some("Too many wrong attempts. Sign in with your password.".to_string());
                    return self.update(Message::SignOut);
                }
            },
            Message::PinDraft(val) => {
                self.pin_draft = val.chars().filter(|c| c.is_ascii_digit()).take(6).collect();
            }
            Message::SavePin => match store::set_pin(&self.pin_draft) {
                Ok(()) => {
                    self.pin_enabled = true;
                    self.pin_draft.clear();
                    self.notice = Some("App PIN saved.".to_string());
                }
                Err(e) => {
                    self.error = Some(e);
                }
            },
            Message::RemovePin => {
                store::clear_pin();
                self.pin_enabled = false;
                self.pin_locked = false;
                self.pin_draft.clear();
                self.notice = Some("App PIN removed.".to_string());
            }
            Message::CheckUpdate => return Self::check_update_task(self.origin.clone()),
    Message::UpdateChecked(res) => {
        if let Ok(info) = res {
            if let Some(ref up) = info {
                if let Some(ver) = &up.version {
                    if store::should_notify_update(ver) {
                        let _ = notify_rust::Notification::new()
                            .summary("Vesten update available")
                            .body(&format!("Vesten v{ver} is ready to install."))
                            .show();
                    }
                }
            }
            self.update_info = info;
        }
    }
            Message::InstallUpdate => {
                if self.update_downloading {
                    return Task::none();
                }
                if let Some(info) = &self.update_info {
                    if let Some((name, url, size)) = updater::platform_asset_url(info) {
                        self.update_downloading = true;
                        self.error = None;
                        self.notice = Some("Downloading update...".to_string());
                        let sums_url = updater::sums_asset_url(info);
                        return Task::perform(
                            async move {
                                let (path, should_exit) =
                                    updater::download_and_verify_update(name, url, size, sums_url).await?;
                                let msg = if should_exit {
                                    "Installing update and restarting Vesten...".to_string()
                                } else {
                                    format!("Update ready at {}", path.display())
                                };
                                Ok((msg, should_exit))
                            },
                            Message::UpdateDownloaded,
                        );
                    } else if let Some(url) = &info.url {
                        let _ = open::that(url);
                    }
                }
            }
            Message::UpdateDownloaded(res) => {
                self.update_downloading = false;
                match res {
                    Ok((msg, should_exit)) => {
                        self.notice = Some(msg);
                        if should_exit {
                            return iced::exit();
                        }
                    }
                    Err(e) => self.error = Some(e),
                }
            }
            Message::ActionDone(res) => match res {
                Ok(note) => {
                    if note == "Account deleted." {
                        return self.update(Message::SignOut);
                    }
                    if !note.is_empty() {
                        self.notice = Some(note);
                    }
                    let mut tasks = vec![self.refresh_task()];
                    if matches!(self.route, Route::Settings) {
                        tasks.push(self.load_security_task());
                    }
                    if matches!(self.route, Route::Profile) {
                        tasks.push(self.load_archived_task());
                    }
                    if let Route::CrewInfo(cid) = &self.route {
                        tasks.push(self.load_invites_task(cid.clone()));
                    }
                    if self.crew_drawer_open {
                        if let Route::Thread(cid) = &self.route {
                            tasks.push(self.load_invites_task(cid.clone()));
                        }
                    }
                    return Task::batch(tasks);
                }
                Err(e) => {
                    self.error = Some(e);
                }
            },
        }
        Task::none()
    }

    fn merge_messages(&mut self, incoming: Vec<MessageVm>, append_older: bool) {
        let mut by_id: HashMap<String, MessageVm> = HashMap::new();
        for existing in self.messages.drain(..) {
            by_id.insert(existing.id.clone(), existing);
        }
        for msg in incoming {
            by_id.insert(msg.id.clone(), msg);
        }
        let _ = append_older;
        self.messages = by_id.into_values().collect();
        self.sort_messages();
    }

    fn sort_messages(&mut self) {
        self.messages.sort_by(|a, b| {
            let ord = time_util::compare_iso(&a.created_at, &b.created_at);
            if ord == Ordering::Equal {
                a.id.cmp(&b.id)
            } else {
                ord
            }
        });
    }

    fn submit_moment_task(
        &self,
        kind: String,
        audience: String,
        crew_id: Option<String>,
        ttl: Option<u32>,
        body: String,
        photos: Vec<PendingFile>,
    ) -> Task<Message> {
        let Some(meta) = self.session.clone() else {
            return Task::none();
        };
        let Some(ring) = meta.key_ring else {
            return Task::none();
        };
        let friends = self.snap.friends.clone();
        let convs = self.snap.conversations.clone();
        let my_id = self.snap.user_id.clone();
        let origin = self.origin.clone();
        Task::perform(
            async move {
                let mut api = ApiClient::new(origin).map_err(|e| e.to_string())?;
                api.set_token(Some(meta.token));
                let post_key = create_conversation_key();
                let mut atts = Vec::new();
                let mut media_ids = Vec::new();
                for p in photos.into_iter().take(4) {
                    let enc = encrypt_blob(&post_key, &p.bytes).map_err(|e| e.to_string())?;
                    let mid = api.upload_media(enc, None).await.map_err(|e| e.to_string())?;
                    media_ids.push(mid.clone());
                    atts.push(MomentAttachment {
                        id: mid,
                        name: p.name,
                        mime: p.mime,
                        size: p.bytes.len() as u64,
                        kind: p.kind,
                    });
                }
                let env = encrypt_moment_content(
                    &post_key,
                    &DecryptedMomentContent {
                        text: body,
                        attachments: atts,
                        audience: Some(audience.clone()),
                        crew_id: crew_id.clone(),
                    },
                )
                .map_err(|e| e.to_string())?;
                let mut keys = vec![KeyRecipient {
                    user_id: my_id,
                    wrapped_key: wrap_key_for(&post_key, &ring.box_public_key)
                        .map_err(|e| e.to_string())?,
                }];
                for f in &friends {
                    let include = match audience.as_str() {
                        "only_me" => false,
                        "inner" => f.inner_circle,
                        "crew" => convs
                            .iter()
                            .find(|c| Some(&c.id) == crew_id.as_ref())
                            .map(|c| c.members.iter().any(|m| m.id == f.id))
                            .unwrap_or(false),
                        _ => true,
                    };
                    if include {
                        if let Ok(wk) = wrap_key_for(&post_key, &f.pub_box) {
                            keys.push(KeyRecipient {
                                user_id: f.id.clone(),
                                wrapped_key: wk,
                            });
                        }
                    }
                }
                api.create_moment(
                    &generate_id(),
                    &kind,
                    &env.ciphertext,
                    &env.nonce,
                    &audience,
                    crew_id.as_deref(),
                    ttl,
                    &keys,
                    &media_ids,
                )
                .await
                .map_err(|e| e.to_string())?;
                Ok(if kind == "ember" {
                    "Ember shared.".to_string()
                } else {
                    "Moment posted.".to_string()
                })
            },
            Message::ActionDone,
        )
    }

    fn save_setting(
        &self,
        discoverable: Option<bool>,
        presence: Option<bool>,
        typing: Option<bool>,
    ) -> Task<Message> {
        let Some(meta) = self.session.clone() else {
            return Task::none();
        };
        let origin = self.origin.clone();
        Task::perform(
            async move {
                let mut api = ApiClient::new(origin).map_err(|e| e.to_string())?;
                api.set_token(Some(meta.token));
                api.update_settings(discoverable, presence, typing)
                    .await
                    .map_err(|e| e.to_string())?;
                Ok(String::new())
            },
            Message::ActionDone,
        )
    }

    fn presence_label(&self, online: bool, last_seen_at: Option<&str>) -> String {
        if online {
            self.t(TextKey::Online).to_string()
        } else if let Some(iso) = last_seen_at {
            let rel = time_util::format_relative_short(iso);
            if rel.is_empty() {
                self.t(TextKey::Offline).to_string()
            } else {
                format!("{} {}", self.t(TextKey::LastSeen), rel)
            }
        } else {
            self.t(TextKey::Offline).to_string()
        }
    }

    fn avatar_widget<'a>(&'a self, uid: &str, name: &str, size: f32) -> Element<'a, Message> {
        if let Some(h) = self.avatar_handles.get(uid) {
            container(
                iced_image(h.clone())
                    .width(Length::Fixed(size))
                    .height(Length::Fixed(size))
                    .content_fit(iced::ContentFit::Cover)
                    .border_radius(Radius::from(size / 2.0)),
            )
            .width(Length::Fixed(size))
            .height(Length::Fixed(size))
            .style(theme::transparent_box)
            .into()
        } else {
            container(text(initials(name)).size((size * 0.36).max(11.0)).color(theme::ink()))
                .width(Length::Fixed(size))
                .height(Length::Fixed(size))
                .center_x(Length::Fixed(size))
                .center_y(Length::Fixed(size))
                .style(theme::avatar_badge)
                .into()
        }
    }

    fn avatar_with_dot<'a>(
        &'a self,
        uid: &str,
        name: &str,
        size: f32,
        online: bool,
    ) -> Element<'a, Message> {
        let dot_size = (size * 0.28).clamp(9.0, 14.0);
        let dot = container(Space::new())
            .width(Length::Fixed(dot_size))
            .height(Length::Fixed(dot_size))
            .style(if online {
                theme::online_dot
            } else {
                theme::offline_dot
            });
        stack![
            self.avatar_widget(uid, name, size),
            container(dot)
                .width(Length::Fixed(size))
                .height(Length::Fixed(size))
                .align_x(Alignment::End)
                .align_y(Alignment::End),
        ]
        .width(Length::Fixed(size))
        .height(Length::Fixed(size))
        .into()
    }

    fn clickable_avatar<'a>(
        &'a self,
        uid: String,
        name: &str,
        size: f32,
    ) -> Element<'a, Message> {
        button(self.avatar_widget(&uid, name, size))
            .on_press(Message::OpenUserProfile(uid))
            .padding(0)
            .style(theme::ghost_button)
            .into()
    }

    fn clickable_handle<'a>(
        &'a self,
        uid: String,
        handle: &str,
        size: u32,
        color: iced::Color,
    ) -> Element<'a, Message> {
        button(text(format!("@{handle}")).size(size).color(color))
            .on_press(Message::OpenUserProfile(uid))
            .padding([0, 2])
            .style(theme::ghost_button)
            .into()
    }

    fn view(&self) -> Element<'_, Message> {
        let bg = AmbientScene::view();
        if self.session.is_none() {
            let mut layers = stack![bg, self.view_auth()]
                .width(Length::Fill)
                .height(Length::Fill);
            if let Some(notice) = &self.signed_out_notice {
                let modal = container(
                    container(
                        column![
                            icons::render(Icon::Lock, 28.0, theme::accent()),
                            text("You have been signed out").size(20).color(theme::ink()),
                            text(notice.as_str()).size(13).color(theme::muted()),
                            button(text("Sign in again").size(13).color(theme::on_accent()))
                                .on_press(Message::DismissSignedOut)
                                .style(theme::primary_button)
                                .padding([10, 20]),
                        ]
                        .spacing(12)
                        .align_x(Alignment::Center),
                    )
                    .max_width(420)
                    .padding(24)
                    .style(theme::elevated_card),
                )
                .width(Length::Fill)
                .height(Length::Fill)
                .align_x(Alignment::Center)
                .align_y(Alignment::Center)
                .style(|_: &Theme| container::Style {
                    background: Some(Background::Color(Color::from_rgba(0.0, 0.0, 0.0, 0.68))),
                    ..Default::default()
                });
                layers = layers.push(modal);
            }
            return layers.into();
        }
        if self.pin_locked {
            return stack![bg, self.view_pin_lock()]
                .width(Length::Fill)
                .height(Length::Fill)
                .into();
        }
        if !self.recovery_codes.is_empty() {
            return stack![bg, self.view_recovery_codes()]
                .width(Length::Fill)
                .height(Length::Fill)
                .into();
        }

        let unread_dm: u32 = self.snap.conversations.iter().map(|c| c.unread).sum();
        let rail = self.view_sidebar(unread_dm);

        let body: Element<'_, Message> = match &self.route {
            Route::Home => self.view_home(unread_dm),
            Route::Friends => self.view_friends(),
            Route::Create => self.view_create(),
            Route::Plans => self.view_plans(),
            Route::Profile => self.view_profile(),
            Route::UserProfile(uid) => self.view_user_profile(uid),
            Route::Chats => self.view_messages_split(None),
            Route::Thread(cid) => self.view_messages_split(Some(cid.as_str())),
            Route::ChatInfo(cid) => self.view_chat_info(cid),
            Route::CrewInfo(cid) => self.view_crew_info(cid),
            Route::CreateCrew => self.view_create_crew(),
            Route::JoinInvite => self.view_join_invite(),
            Route::CreatePlan(cid) => self.view_plan_form(cid, false),
            Route::EditPlan(pid) => self.view_plan_form(pid, true),
            Route::Settings => self.view_settings(),
            Route::Activity => self.view_activity(),
        };

        let mut content_col = column![];
        if let Some(err) = &self.error {
            let safe_err = vesten_core::error::sanitize_error_text(err);
            content_col = content_col.push(
                container(
                    row![
                        text(safe_err).size(13).color(theme::danger()).width(Length::Fill),
                        button(icons::render(Icon::Close, 14.0, theme::danger()))
                            .on_press(Message::DismissBanner)
                            .style(theme::ghost_button)
                            .padding(2),
                    ]
                    .align_y(Alignment::Center)
                    .spacing(8),
                )
                .width(Length::Fill)
                .padding([8, 16])
                .style(theme::toast_error),
            );
        }
        if let Some(note) = &self.notice {
            content_col = content_col.push(
                container(
                    row![
                        text(note.as_str()).size(13).color(theme::success()).width(Length::Fill),
                        button(icons::render(Icon::Close, 14.0, theme::success()))
                            .on_press(Message::DismissBanner)
                            .style(theme::ghost_button)
                            .padding(2),
                    ]
                    .align_y(Alignment::Center)
                    .spacing(8),
                )
                .width(Length::Fill)
                .padding([8, 16])
                .style(theme::toast_notice),
            );
        }
        content_col = content_col.push(body);

        let shell = row![
            rail,
            content_col.width(Length::Fill).height(Length::Fill),
        ]
        .width(Length::Fill)
        .height(Length::Fill);

        let mut layers = stack![bg, shell]
            .width(Length::Fill)
            .height(Length::Fill);

        if let Some(eid) = &self.active_ember_id {
            if let Some(ember) = self.snap.moments.iter().find(|m| &m.id == eid) {
                layers = layers.push(self.view_ember_modal(ember));
            }
        }
        if let Some(mid) = &self.viewing_image_id {
            if let Some(handle) = self.media_handles.get(mid) {
                let cid = self.active_thread_id.clone().unwrap_or_default();
                let file_name = self
                    .messages
                    .iter()
                    .find(|m| m.media_id.as_deref() == Some(mid.as_str()))
                    .and_then(|m| m.media_name.clone())
                    .unwrap_or_else(|| "vesten-photo.jpg".to_string());
                layers = layers.push(self.view_image_lightbox(cid, mid.clone(), file_name, handle.clone()));
            }
        }
        if self.ember_composer_open {
            layers = layers.push(self.view_ember_composer_modal());
        }
        if let Some((handle, digits)) = &self.safety_peer {
            layers = layers.push(self.view_safety(handle, digits));
        }

        layers.into()
    }

    fn view_sidebar(&self, unread_dm: u32) -> Element<'_, Message> {
        let day_icon = if time_util::is_daytime() {
            Icon::Sun
        } else {
            Icon::Moon
        };
        let brand = button(
            row![
                iced_image(self.mark_handle.clone()).width(30).height(30),
                text("Vesten").size(22).color(theme::ink()),
                Space::new().width(Length::Fill),
                icons::render(day_icon, 14.0, theme::accent()),
            ]
            .spacing(10)
            .align_y(Alignment::Center),
        )
        .on_press(Message::Navigate(Route::Home))
        .padding([6, 8])
        .width(Length::Fill)
        .style(theme::ghost_button);

        let profile_avatar = self.avatar_widget(&self.snap.user_id, &self.snap.display_name, 22.0);
        let profile_active = matches!(self.route, Route::Profile);
        let profile_nav = button(
            row![
                profile_avatar,
                text(self.t(TextKey::Profile))
                    .size(14)
                    .color(if profile_active { theme::ink() } else { theme::muted() }),
            ]
            .spacing(12)
            .align_y(Alignment::Center),
        )
        .on_press(Message::Navigate(Route::Profile))
        .width(Length::Fill)
        .padding([10, 12])
        .style(theme::nav_button(profile_active));

        let mut col = column![
            brand,
            Space::new().height(16),
            nav_icon_item(
                Icon::Home,
                self.t(TextKey::Home),
                self.route == Route::Home,
                Route::Home,
                0,
            ),
            nav_icon_item(
                Icon::Users,
                self.t(TextKey::Friends),
                self.route == Route::Friends,
                Route::Friends,
                self.snap.incoming.len() as u32,
            ),
            nav_icon_item(
                Icon::Message,
                self.t(TextKey::Messages),
                matches!(
                    self.route,
                    Route::Chats | Route::Thread(_) | Route::ChatInfo(_) | Route::CrewInfo(_) | Route::CreateCrew | Route::JoinInvite
                ),
                Route::Chats,
                unread_dm,
            ),
            nav_icon_item(
                Icon::PlusSquare,
                self.t(TextKey::Create),
                self.route == Route::Create,
                Route::Create,
                0,
            ),
            nav_icon_item(
                Icon::Calendar,
                self.t(TextKey::Plans),
                matches!(self.route, Route::Plans | Route::CreatePlan(_) | Route::EditPlan(_)),
                Route::Plans,
                0,
            ),
            nav_icon_item(
                Icon::Bell,
                self.t(TextKey::Activity),
                self.route == Route::Activity,
                Route::Activity,
                self.snap.unread_notifications,
            ),
            profile_nav,
            Space::new().height(Length::Fill),
        ]
        .spacing(6)
        .padding([18, 14])
        .width(Length::Fixed(222.0))
        .height(Length::Fill);

        if let Some(info) = &self.update_info {
            let ver = info.version.as_deref().unwrap_or("");
            let label = if self.update_downloading {
                format!("Downloading v{ver}...")
            } else {
                format!("{} v{ver}", self.t(TextKey::UpdateReady))
            };
            let btn = button(
                row![
                    icons::render(Icon::Download, 15.0, theme::on_accent()),
                    text(label).size(12).color(theme::on_accent()),
                ]
                .spacing(8)
                .align_y(Alignment::Center),
            )
            .width(Length::Fill)
            .padding([8, 12])
            .style(theme::primary_button);
            let btn = if self.update_downloading {
                btn
            } else {
                btn.on_press(Message::InstallUpdate)
            };
            col = col.push(btn);
            if let Some(notes) = &info.notes {
                let lines: Vec<String> = notes
                    .lines()
                    .map(|line| {
                        line.trim()
                            .trim_start_matches('#')
                            .trim()
                            .trim_start_matches('-')
                            .trim()
                            .replace("**", "")
                    })
                    .filter(|line| line.len() > 3)
                    .take(4)
                    .collect();
                if !lines.is_empty() {
                    col = col.push(text(lines.join("\n")).size(11).color(theme::muted()));
                }
            }
        }

        col = col
            .push(nav_icon_item(
                Icon::Settings,
                self.t(TextKey::Settings),
                self.route == Route::Settings,
                Route::Settings,
                0,
            ))
            .push(
                row![
                    text(format!("@{}", self.snap.handle))
                        .size(11)
                        .color(theme::muted())
                        .width(Length::Fill),
                    text(format!("v{DESKTOP_VERSION}"))
                        .size(11)
                        .color(theme::muted()),
                ]
                .padding([6, 10]),
            );

        container(col).style(theme::rail_style).into()
    }

    fn view_auth(&self) -> Element<'_, Message> {
        let mut card = column![
            row![
                iced_image(self.mark_handle.clone()).width(48).height(48),
                column![
                    text("Vesten").size(32).color(theme::ink()),
                    text(self.t(TextKey::Tagline)).size(13).color(theme::muted()),
                ]
                .spacing(2),
            ]
            .spacing(14)
            .align_y(Alignment::Center),
            Space::new().height(4),
            row![
                button(text(self.t(TextKey::SignIn)).size(13))
                    .on_press(Message::AuthTab(0))
                    .style(theme::nav_button(self.auth_tab == 0))
                    .padding([8, 14]),
                button(text(self.t(TextKey::CreateAccount)).size(13))
                    .on_press(Message::AuthTab(1))
                    .style(theme::nav_button(self.auth_tab == 1))
                    .padding([8, 14]),
                button(text(self.t(TextKey::Recover)).size(13))
                    .on_press(Message::AuthTab(2))
                    .style(theme::nav_button(self.auth_tab == 2))
                    .padding([8, 14]),
            ]
            .spacing(8),
        ]
        .spacing(12)
        .padding(32)
        .width(Length::Fixed(450.0));

        if let Some(err) = &self.error {
            let safe_err = vesten_core::error::sanitize_error_text(err);
            card = card.push(text(safe_err).size(13).color(theme::danger()));
        }
        if let Some(note) = &self.notice {
            card = card.push(text(note.as_str()).size(13).color(theme::success()));
        }
        if self.auth_tab == 2 {
            if self.recover_token.is_none() {
                card = card
                    .push(
                        text_input(self.t(TextKey::Handle), &self.auth_handle)
                            .on_input(Message::AuthHandle)
                            .style(theme::frost_input)
                            .padding(11),
                    )
                    .push(
                        text_input("Recovery code", &self.recover_code)
                            .on_input(Message::RecoverCode)
                            .style(theme::frost_input)
                            .padding(11),
                    )
                    .push(
                        button(text("Verify code").size(14))
                            .on_press(Message::SubmitRecoverStart)
                            .style(theme::primary_button)
                            .padding([11, 18])
                            .width(Length::Fill),
                    )
                    .push(
                        text_input("Or send email reset link", &self.recover_email)
                            .on_input(Message::RecoverEmail)
                            .style(theme::frost_input)
                            .padding(11),
                    )
                    .push(
                        button(text("Email reset link").size(13))
                            .on_press(Message::SubmitEmailReset)
                            .style(theme::soft_button)
                            .padding([10, 18])
                            .width(Length::Fill),
                    );
            } else {
                card = card
                    .push(
                        text(format!("Code verified for @{}.", self.recover_handle))
                            .size(13)
                            .color(theme::success()),
                    )
                    .push(
                        text_input("New password (10+ chars)", &self.recover_new_pass)
                            .on_input(Message::RecoverNewPassword)
                            .secure(true)
                            .style(theme::frost_input)
                            .padding(11),
                    )
                    .push(
                        button(text("Reset password").size(14))
                            .on_press(Message::SubmitRecoverComplete)
                            .style(theme::primary_button)
                            .padding([11, 18])
                            .width(Length::Fill),
                    );
            }
        } else {
            card = card.push(
                text_input(self.t(TextKey::Handle), &self.auth_handle)
                    .on_input(Message::AuthHandle)
                    .style(theme::frost_input)
                    .padding(11),
            );
            if self.auth_tab == 0 {
                if let Some(code) = &self.qr_code_text {
                    card = card.push(
                        container(
                            column![
                                text("Pairing code").size(11).color(theme::muted()),
                                text(code.as_str()).size(26).color(theme::accent()),
                                text("Enter this code in Settings > Link desktop device on your phone or web app.")
                                    .size(11)
                                    .color(theme::muted()),
                            ]
                            .spacing(4)
                            .align_x(Alignment::Center)
                            .width(Length::Fill),
                        )
                        .padding(12)
                        .width(Length::Fill)
                        .style(theme::surface_card),
                    );
                } else {
                    card = card.push(
                        button(text("Pair with phone / web code").size(12))
                            .on_press(Message::StartQrLogin)
                            .style(theme::soft_button)
                            .padding([8, 14])
                            .width(Length::Fill),
                    );
                }
            }
            if self.auth_tab == 1 {
                if let Some((avail, reason)) = &self.handle_avail {
                    card = card.push(
                        text(if *avail {
                            "Handle is available".to_string()
                        } else {
                            reason.clone().unwrap_or_else(|| "Taken".to_string())
                        })
                        .size(12)
                        .color(if *avail {
                            theme::success()
                        } else {
                            theme::danger()
                        }),
                    );
                }
                card = card.push(
                    text_input(self.t(TextKey::DisplayName), &self.auth_name)
                        .on_input(Message::AuthDisplayName)
                        .style(theme::frost_input)
                        .padding(11),
                );
            }
            card = card
                .push(
                    text_input(self.t(TextKey::Password), &self.auth_password)
                        .on_input(Message::AuthPassword)
                        .secure(true)
                        .on_submit(Message::SubmitAuth)
                        .style(theme::frost_input)
                        .padding(11),
                )
                .push(
                    button(
                        text(if self.busy {
                            "Working..."
                        } else if self.auth_tab == 0 {
                            self.t(TextKey::SignIn)
                        } else {
                            self.t(TextKey::CreateAccount)
                        })
                        .size(14),
                    )
                    .on_press_maybe((!self.busy).then_some(Message::SubmitAuth))
                    .style(theme::primary_button)
                    .padding([11, 20])
                    .width(Length::Fill),
                );
        }
        container(container(card).style(theme::modal_card))
            .width(Length::Fill)
            .height(Length::Fill)
            .center_x(Length::Fill)
            .center_y(Length::Fill)
            .into()
    }

    fn view_recovery_codes(&self) -> Element<'_, Message> {
        let mut col = column![
            row![
                icons::render(Icon::Shield, 24.0, theme::accent()),
                text("Save your recovery codes").size(22).color(theme::ink()),
            ]
            .spacing(10)
            .align_y(Alignment::Center),
            text("Each code works once if you forget your password.")
                .size(13)
                .color(theme::muted()),
        ]
        .spacing(10)
        .padding(28)
        .width(Length::Fixed(460.0));
        for c in &self.recovery_codes {
            col = col.push(
                container(text(c.as_str()).size(14).color(theme::ink()))
                    .padding(10)
                    .width(Length::Fill)
                    .style(theme::elevated_card),
            );
        }
        col = col.push(
            button(text("I saved them").size(14))
                .on_press(Message::DismissCodes)
                .style(theme::primary_button)
                .padding([10, 20])
                .width(Length::Fill),
        );
        container(container(scrollable(col)).style(theme::modal_card))
            .width(Length::Fill)
            .height(Length::Fill)
            .center_x(Length::Fill)
            .center_y(Length::Fill)
            .into()
    }

    fn view_safety<'a>(&'a self, handle: &'a str, digits: &'a [String]) -> Element<'a, Message> {
        let formatted = digits
            .chunks(4)
            .map(|c| c.join("  "))
            .collect::<Vec<_>>()
            .join("\n");
        let card = column![
            row![
                icons::render(Icon::Shield, 20.0, theme::accent()),
                text(format!("Safety number for @{handle}"))
                    .size(18)
                    .color(theme::ink())
                    .width(Length::Fill),
                button(icons::render(Icon::Close, 18.0, theme::muted()))
                    .on_press(Message::CloseSafety)
                    .style(theme::ghost_button)
                    .padding(4),
            ]
            .spacing(10)
            .align_y(Alignment::Center),
            text("Compare these 60 digits with your friend over a trusted channel.")
                .size(13)
                .color(theme::muted()),
            container(text(formatted).size(16).color(theme::ink()))
                .padding(18)
                .width(Length::Fill)
                .style(theme::elevated_card),
            button(text(self.t(TextKey::Close)).size(14))
                .on_press(Message::CloseSafety)
                .style(theme::primary_button)
                .padding([9, 18])
                .width(Length::Fill),
        ]
        .spacing(14)
        .padding(24)
        .width(Length::Fixed(430.0));
        container(container(card).style(theme::modal_card))
            .width(Length::Fill)
            .height(Length::Fill)
            .center_x(Length::Fill)
            .center_y(Length::Fill)
            .style(theme::modal_overlay)
            .into()
    }

    fn view_image_lightbox<'a>(
        &'a self,
        cid: String,
        mid: String,
        file_name: String,
        handle: iced_image::Handle,
    ) -> Element<'a, Message> {
        container(
            column![
                row![
                    Space::new().width(Length::Fill),
                    button(
                        row![
                            icons::render(Icon::Download, 16.0, Color::WHITE),
                            text("Save").size(13).color(Color::WHITE),
                        ]
                        .spacing(6)
                        .align_y(Alignment::Center),
                    )
                    .on_press(Message::SaveImage(cid, mid, file_name))
                    .style(theme::soft_button)
                    .padding([8, 14]),
                    button(icons::render(Icon::Close, 22.0, Color::WHITE))
                        .on_press(Message::CloseImageViewer)
                        .style(theme::ghost_button)
                        .padding(10),
                ]
                .spacing(8)
                .align_y(Alignment::Center)
                .width(Length::Fill),
                container(
                    iced_image(handle)
                        .width(Length::Fill)
                        .height(Length::Fill)
                        .content_fit(iced::ContentFit::Contain),
                )
                .width(Length::Fill)
                .height(Length::Fill)
                .center_x(Length::Fill)
                .center_y(Length::Fill),
            ]
            .spacing(8)
            .padding(16)
            .width(Length::Fill)
            .height(Length::Fill),
        )
        .width(Length::Fill)
        .height(Length::Fill)
        .style(|_theme: &Theme| container::Style {
            background: Some(Background::Color(Color::from_rgba(0.0, 0.0, 0.0, 0.96))),
            ..Default::default()
        })
        .into()
    }

    fn view_ember_modal<'a>(&'a self, ember: &'a MomentVm) -> Element<'a, Message> {
        let is_mine = ember.author_id == self.snap.user_id;
        let embers: Vec<&MomentVm> = self
            .snap
            .moments
            .iter()
            .filter(|m| m.kind == "ember")
            .collect();
        let active_idx = embers
            .iter()
            .position(|m| m.id == ember.id)
            .unwrap_or(0);
        let prev_id = if active_idx > 0 {
            embers.get(active_idx - 1).map(|m| m.id.clone())
        } else {
            None
        };
        let next_id = embers.get(active_idx + 1).map(|m| m.id.clone());

        let mut progress_row = row![].spacing(4);
        for idx in 0..embers.len().max(1) {
            let filled = idx <= active_idx;
            progress_row = progress_row.push(
                container(Space::new().width(Length::Fill).height(Length::Fixed(3.0)))
                    .width(Length::Fill)
                    .style(move |_theme: &Theme| container::Style {
                        background: Some(Background::Color(if filled {
                            Color::WHITE
                        } else {
                            Color::from_rgba(1.0, 1.0, 1.0, 0.28)
                        })),
                        border: Border {
                            radius: Radius::from(2.0),
                            ..Default::default()
                        },
                        ..Default::default()
                    }),
            );
        }

        let expiry_note = ember
            .expires_at
            .as_deref()
            .map(|iso| format!("{} {}", time_util::format_relative_short(iso), ember.audience))
            .unwrap_or_else(|| ember.audience.clone());

        let mut header_row = row![
            self.clickable_avatar(ember.author_id.clone(), &ember.author_handle, 38.0),
            column![
                self.clickable_handle(
                    ember.author_id.clone(),
                    &ember.author_handle,
                    14,
                    Color::WHITE
                ),
                text(expiry_note)
                    .size(11)
                    .color(Color::from_rgba(1.0, 1.0, 1.0, 0.72)),
            ]
            .spacing(2)
            .width(Length::Fill),
        ]
        .spacing(10)
        .align_y(Alignment::Center);
        if is_mine {
            header_row = header_row.push(
                button(icons::render(Icon::Trash, 16.0, Color::WHITE))
                    .on_press(Message::DeleteMoment(ember.id.clone()))
                    .style(theme::ghost_button)
                    .padding(6),
            );
        }
        header_row = header_row.push(
            button(icons::render(Icon::Close, 20.0, Color::WHITE))
                .on_press(Message::CloseEmberViewer)
                .style(theme::ghost_button)
                .padding(6),
        );

        let body: Element<'a, Message> = if let Some(att) = ember.attachments.first() {
            if let Some(h) = self.media_handles.get(&att.id) {
                iced_image(h.clone())
                    .width(Length::Fill)
                    .height(Length::Fill)
                    .content_fit(iced::ContentFit::Contain)
                    .into()
            } else {
                container(text(ember.text.as_str()).size(22).color(Color::WHITE))
                    .width(Length::Fill)
                    .height(Length::Fill)
                    .center_x(Length::Fill)
                    .center_y(Length::Fill)
                    .padding(28)
                    .into()
            }
        } else {
            container(text(ember.text.as_str()).size(24).color(Color::WHITE))
                .width(Length::Fill)
                .height(Length::Fill)
                .center_x(Length::Fill)
                .center_y(Length::Fill)
                .padding(32)
                .into()
        };

        let mut footer = column![].spacing(10);
        if ember.attachments.first().is_some() && !ember.text.is_empty() {
            footer = footer.push(text(ember.text.as_str()).size(14).color(Color::WHITE));
        }
        let controls = row![
            text_input("Add a reply...", &self.comment_draft)
                .on_input(Message::CommentDraft)
                .on_submit(Message::SubmitComment(ember.clone()))
                .padding([10, 14])
                .width(Length::Fill),
            button(icons::render(
                if ember.warmed_by_me {
                    Icon::HeartFilled
                } else {
                    Icon::Heart
                },
                18.0,
                if ember.warmed_by_me {
                    theme::accent()
                } else {
                    Color::WHITE
                }
            ))
            .on_press(Message::ToggleWarm(ember.clone()))
            .style(theme::ghost_button)
            .padding(8),
            button(icons::render(Icon::Send, 18.0, Color::WHITE))
                .on_press(Message::SubmitComment(ember.clone()))
                .style(theme::primary_button)
                .padding(9),
        ]
        .spacing(8)
        .align_y(Alignment::Center);
        footer = footer.push(controls);

        let stage = container(
            column![
                progress_row,
                header_row,
                container(body)
                    .width(Length::Fill)
                    .height(Length::Fill),
                footer,
            ]
            .spacing(12)
            .padding(16)
            .width(Length::Fill)
            .height(Length::Fill),
        )
        .width(Length::Fixed(520.0))
        .height(Length::Fill)
        .style(|_theme: &Theme| container::Style {
            background: Some(Background::Color(Color::from_rgb8(12, 14, 20))),
            border: Border {
                color: Color::from_rgba(1.0, 1.0, 1.0, 0.14),
                width: 1.0,
                radius: Radius::from(18.0),
            },
            ..Default::default()
        });

        let left_btn: Element<'a, Message> = if let Some(pid) = prev_id {
            button(icons::render(Icon::Back, 24.0, Color::WHITE))
                .on_press(Message::OpenEmberViewer(pid))
                .style(theme::ghost_button)
                .padding(14)
                .into()
        } else {
            Space::new().width(Length::Fixed(52.0)).into()
        };
        let right_btn: Element<'a, Message> = if let Some(nid) = next_id {
            button(icons::render(Icon::Forward, 24.0, Color::WHITE))
                .on_press(Message::OpenEmberViewer(nid))
                .style(theme::ghost_button)
                .padding(14)
                .into()
        } else {
            Space::new().width(Length::Fixed(52.0)).into()
        };

        container(
            row![left_btn, stage, right_btn]
                .spacing(18)
                .align_y(Alignment::Center)
                .height(Length::Fill),
        )
        .width(Length::Fill)
        .height(Length::Fill)
        .padding([16, 20])
        .center_x(Length::Fill)
        .center_y(Length::Fill)
        .style(|_theme: &Theme| container::Style {
            background: Some(Background::Color(Color::from_rgba(0.0, 0.0, 0.0, 0.96))),
            ..Default::default()
        })
        .into()
    }

    fn view_ember_composer_modal(&self) -> Element<'_, Message> {
        let preview: Element<'_, Message> = if let Some(h) = &self.ember_preview_handle {
            container(
                iced_image(h.clone())
                    .width(Length::Fill)
                    .height(Length::Fixed(240.0))
                    .content_fit(iced::ContentFit::Cover)
                    .border_radius(Radius::from(14.0)),
            )
            .width(Length::Fill)
            .style(theme::elevated_card)
            .into()
        } else {
            container(
                column![
                    icons::render(Icon::Camera, 36.0, theme::accent()),
                    text(self.t(TextKey::NewEmber)).size(15).color(theme::ink()),
                    text("Add a quick photo or caption below.")
                        .size(12)
                        .color(theme::muted()),
                ]
                .spacing(8)
                .align_x(Alignment::Center),
            )
            .width(Length::Fill)
            .height(Length::Fixed(200.0))
            .center_x(Length::Fill)
            .center_y(Length::Fixed(200.0))
            .style(theme::elevated_card)
            .into()
        };

        let ttl_row = row![
            icons::render(Icon::Clock, 15.0, theme::muted()),
            button(text("1h").size(12))
                .on_press(Message::EmberTtl(1))
                .style(theme::nav_button(self.ember_ttl == 1))
                .padding([6, 12]),
            button(text("6h").size(12))
                .on_press(Message::EmberTtl(6))
                .style(theme::nav_button(self.ember_ttl == 6))
                .padding([6, 12]),
            button(text("24h").size(12))
                .on_press(Message::EmberTtl(24))
                .style(theme::nav_button(self.ember_ttl == 24))
                .padding([6, 12]),
            button(text("72h").size(12))
                .on_press(Message::EmberTtl(72))
                .style(theme::nav_button(self.ember_ttl == 72))
                .padding([6, 12]),
        ]
        .spacing(6)
        .align_y(Alignment::Center);

        let aud_row = row![
            button(text(self.t(TextKey::AudienceFriends)).size(12))
                .on_press(Message::EmberAudience("friends".to_string()))
                .style(theme::nav_button(self.ember_audience == "friends"))
                .padding([6, 10]),
            button(text(self.t(TextKey::AudienceInner)).size(12))
                .on_press(Message::EmberAudience("inner".to_string()))
                .style(theme::nav_button(self.ember_audience == "inner"))
                .padding([6, 10]),
            button(text(self.t(TextKey::AudienceCrew)).size(12))
                .on_press(Message::EmberAudience("crew".to_string()))
                .style(theme::nav_button(self.ember_audience == "crew"))
                .padding([6, 10]),
            button(text(self.t(TextKey::AudienceOnlyMe)).size(12))
                .on_press(Message::EmberAudience("only_me".to_string()))
                .style(theme::nav_button(self.ember_audience == "only_me"))
                .padding([6, 10]),
        ]
        .spacing(6);

        let mut card = column![
            row![
                icons::render(Icon::Camera, 18.0, theme::accent()),
                text(self.t(TextKey::NewEmber))
                    .size(18)
                    .color(theme::ink())
                    .width(Length::Fill),
                button(icons::render(Icon::Close, 18.0, theme::muted()))
                    .on_press(Message::CloseEmberComposer)
                    .style(theme::ghost_button)
                    .padding(4),
            ]
            .spacing(10)
            .align_y(Alignment::Center),
            preview,
            text_input(self.t(TextKey::CaptionPlaceholder), &self.ember_caption)
                .on_input(Message::EmberCaption)
                .style(theme::frost_input)
                .padding(11),
            ttl_row,
            aud_row,
        ]
        .spacing(12)
        .padding(22)
        .width(Length::Fixed(480.0));

        if self.ember_audience == "crew" {
            let mut crow = row![].spacing(6);
            for c in self.snap.conversations.iter().filter(|c| c.conv_type == "crew") {
                crow = crow.push(
                    button(text(c.title.as_str()).size(12))
                        .on_press(Message::EmberCrewId(c.id.clone()))
                        .style(theme::nav_button(
                            self.ember_crew_id.as_deref() == Some(c.id.as_str()),
                        ))
                        .padding([5, 10]),
                );
            }
            card = card.push(crow);
        }

        let can_share = !self.ember_caption.trim().is_empty() || self.ember_photo.is_some();
        let mut picker_row = row![
            button(
                row![
                    icons::render(Icon::Camera, 15.0, theme::ink()),
                    text(self.t(TextKey::PickPhoto)).size(13),
                ]
                .spacing(8)
                .align_y(Alignment::Center),
            )
            .on_press(Message::PickEmberPhoto)
            .style(theme::soft_button)
            .padding([9, 14]),
        ]
        .spacing(8)
        .align_y(Alignment::Center);

        if self.ember_photo.is_some() {
            picker_row = picker_row.push(
                button(text(self.t(TextKey::Clear)).size(12))
                    .on_press(Message::ClearEmberPhoto)
                    .style(theme::soft_button)
                    .padding([9, 12]),
            );
        }
        picker_row = picker_row.push(Space::new().width(Length::Fill)).push(
            button(
                row![
                    icons::render(Icon::Send, 14.0, theme::on_accent()),
                    text(self.t(TextKey::Share)).size(13),
                ]
                .spacing(8)
                .align_y(Alignment::Center),
            )
            .on_press_maybe(can_share.then_some(Message::SubmitEmber))
            .style(theme::primary_button)
            .padding([9, 18]),
        );

        card = card.push(picker_row);

        container(container(card).style(theme::modal_card))
            .width(Length::Fill)
            .height(Length::Fill)
            .center_x(Length::Fill)
            .center_y(Length::Fill)
            .style(theme::modal_overlay)
            .into()
    }

    fn view_home(&self, unread_dm: u32) -> Element<'_, Message> {
        let embers: Vec<&MomentVm> = self.snap.moments.iter().filter(|m| m.kind == "ember").collect();
        let feed: Vec<&MomentVm> = self.snap.moments.iter().filter(|m| m.kind == "moment").collect();

        let add_ember_btn = button(
            column![
                container(icons::render(Icon::Camera, 22.0, theme::accent()))
                    .width(Length::Fixed(60.0))
                    .height(Length::Fixed(60.0))
                    .center_x(Length::Fixed(60.0))
                    .center_y(Length::Fixed(60.0))
                    .style(theme::ember_ring_add),
                text(self.t(TextKey::YourEmber))
                    .size(11)
                    .color(theme::muted()),
            ]
            .spacing(6)
            .align_x(Alignment::Center),
        )
        .on_press(Message::OpenEmberComposer)
        .padding([4, 6])
        .style(theme::ghost_button);

        let mut ember_row = row![add_ember_btn].spacing(10).padding([8, 4]);
        for e in embers {
            let short_handle: String = e.author_handle.chars().take(10).collect();
            let ring = container(self.avatar_widget(&e.author_id, &e.author_handle, 54.0))
                .width(Length::Fixed(62.0))
                .height(Length::Fixed(62.0))
                .center_x(Length::Fixed(62.0))
                .center_y(Length::Fixed(62.0))
                .style(theme::ember_ring_active);
            ember_row = ember_row.push(
                button(
                    column![ring, text(short_handle).size(11).color(theme::ink())]
                        .spacing(5)
                        .align_x(Alignment::Center),
                )
                .on_press(Message::OpenEmberViewer(e.id.clone()))
                .padding([4, 6])
                .style(theme::ghost_button),
            );
        }

        let embers_tray = container(
            scrollable(ember_row)
                .direction(scrollable::Direction::Horizontal(scrollable::Scrollbar::new())),
        )
        .width(Length::Fill)
        .padding([10, 14])
        .style(theme::surface_card);

        let mut feed_col = column![embers_tray].spacing(18).width(Length::Fixed(600.0));
        if self.is_syncing {
            feed_col = feed_col.push(
                container(
                    row![
                        icons::render(Icon::Refresh, 13.0, theme::accent()),
                        text("Syncing latest updates...").size(12).color(theme::muted()),
                    ]
                    .spacing(6)
                    .align_y(Alignment::Center),
                )
                .padding([6, 12])
                .style(theme::surface_card),
            );
        }

        if self.edit_moment_target.is_some() {
            feed_col = feed_col.push(
                container(
                    row![
                        text_input("Edit moment", &self.edit_moment_draft)
                            .on_input(Message::EditMomentDraft)
                            .style(theme::frost_input)
                            .padding(9)
                            .width(Length::Fill),
                        button(text(self.t(TextKey::Save)).size(12))
                            .on_press(Message::SubmitEditMoment)
                            .style(theme::primary_button)
                            .padding([8, 14]),
                        button(text(self.t(TextKey::Cancel)).size(12))
                            .on_press(Message::CancelEditMoment)
                            .style(theme::soft_button)
                            .padding([8, 14]),
                    ]
                    .spacing(8)
                    .align_y(Alignment::Center),
                )
                .width(Length::Fill)
                .padding(12)
                .style(theme::elevated_card),
            );
        }

        if feed.is_empty() {
            feed_col = feed_col.push(
                container(
                    column![
                        icons::render(Icon::Camera, 32.0, theme::accent()),
                        text(self.t(TextKey::NoMoments)).size(14).color(theme::muted()),
                        button(text(self.t(TextKey::PostMoment)).size(13))
                            .on_press(Message::Navigate(Route::Create))
                            .style(theme::primary_button)
                            .padding([9, 18]),
                    ]
                    .spacing(12)
                    .align_x(Alignment::Center),
                )
                .width(Length::Fill)
                .padding(36)
                .center_x(Length::Fill)
                .style(theme::surface_card),
            );
        }

        for moment in feed {
            feed_col = feed_col.push(self.view_moment_card(moment));
        }

        if self.snap.moments_next_token.is_some() {
            feed_col = feed_col.push(
                container(
                    button(text(self.t(TextKey::LoadMore)).size(13))
                        .on_press(Message::LoadMoreMoments)
                        .style(theme::soft_button)
                        .padding([9, 20]),
                )
                .width(Length::Fill)
                .center_x(Length::Fill),
            );
        }

        let center_feed = container(feed_col)
            .width(Length::Fill)
            .center_x(Length::Fill)
            .padding([18, 20]);

        let right_sidebar = self.view_home_right_rail();

        let main_row = row![
            scrollable(center_feed).width(Length::Fill).height(Length::Fill),
            right_sidebar,
        ]
        .width(Length::Fill)
        .height(Length::Fill);

        let header = row![
            iced_image(self.mark_handle.clone()).width(22).height(22),
            text(self.t(TextKey::Home)).size(19).color(theme::ink()),
            Space::new().width(Length::Fill),
            button(icons::render(Icon::Refresh, 16.0, theme::ink()))
                .on_press(Message::Refresh)
                .style(theme::soft_button)
                .padding([7, 10]),
            header_icon_badge(
                Icon::Bell,
                self.snap.unread_notifications,
                Message::Navigate(Route::Activity),
            ),
            header_icon_badge(
                Icon::Message,
                unread_dm,
                Message::Navigate(Route::Chats),
            ),
        ]
        .spacing(10)
        .align_y(Alignment::Center);

        column![
            container(header)
                .padding([10, 20])
                .width(Length::Fill)
                .style(theme::header_style),
            main_row,
        ]
        .height(Length::Fill)
        .into()
    }

    fn view_moment_card<'a>(&'a self, moment: &'a MomentVm) -> Element<'a, Message> {
        let is_mine = moment.author_id == self.snap.user_id;
        let rel = time_util::format_relative_short(&moment.created_at);
        let meta_line = format!(
            "{}{}{}",
            moment.audience,
            if rel.is_empty() {
                String::new()
            } else {
                format!(" | {rel}")
            },
            if moment.edited { " | edited" } else { "" }
        );

        let mut head = row![
            self.clickable_avatar(moment.author_id.clone(), &moment.author_handle, 38.0),
            column![
                self.clickable_handle(
                    moment.author_id.clone(),
                    &moment.author_handle,
                    14,
                    theme::ink()
                ),
                text(meta_line).size(11).color(theme::muted()),
            ]
            .spacing(1)
            .width(Length::Fill),
        ]
        .spacing(10)
        .align_y(Alignment::Center);

        if is_mine {
            head = head
                .push(
                    button(icons::render(Icon::Edit, 14.0, theme::muted()))
                        .on_press(Message::StartEditMoment(moment.clone()))
                        .style(theme::ghost_button)
                        .padding(6),
                )
                .push(
                    button(icons::render(Icon::Archive, 14.0, theme::muted()))
                        .on_press(Message::ArchiveMoment(moment.id.clone(), true))
                        .style(theme::ghost_button)
                        .padding(6),
                )
                .push(
                    button(icons::render(Icon::Trash, 14.0, theme::danger()))
                        .on_press(Message::DeleteMoment(moment.id.clone()))
                        .style(theme::ghost_button)
                        .padding(6),
                );
        }

        let mut card = column![container(head).padding([12, 16])].spacing(0);

        for att in &moment.attachments {
            if let Some(h) = self.media_handles.get(&att.id) {
                card = card.push(
                    button(
                        iced_image(h.clone())
                            .width(Length::Fill)
                            .height(Length::Fixed(380.0))
                            .content_fit(iced::ContentFit::Cover),
                    )
                    .on_press(Message::OpenImageViewer(att.id.clone()))
                    .padding(0)
                    .width(Length::Fill)
                    .style(theme::ghost_button),
                );
            }
        }

        let mut body_col = column![].spacing(10).padding([12, 16]);
        let mut actions = row![
            button(
                row![
                    icons::render(
                        if moment.warmed_by_me {
                            Icon::HeartFilled
                        } else {
                            Icon::Heart
                        },
                        20.0,
                        if moment.warmed_by_me {
                            theme::accent()
                        } else {
                            theme::ink()
                        }
                    ),
                    text(if moment.warmed_by_me {
                        self.t(TextKey::Warmed)
                    } else {
                        self.t(TextKey::Warm)
                    })
                    .size(13)
                    .color(if moment.warmed_by_me {
                        theme::accent()
                    } else {
                        theme::ink()
                    }),
                ]
                .spacing(6)
                .align_y(Alignment::Center),
            )
            .on_press(Message::ToggleWarm(moment.clone()))
            .style(theme::ghost_button)
            .padding([6, 8]),
            button(
                row![
                    icons::render(Icon::Comment, 19.0, theme::ink()),
                    text(format!("{}", moment.comments.len()))
                        .size(13)
                        .color(theme::ink()),
                ]
                .spacing(6)
                .align_y(Alignment::Center),
            )
            .on_press(Message::CommentToggle(moment.id.clone()))
            .style(theme::ghost_button)
            .padding([6, 8]),
            Space::new().width(Length::Fill),
        ]
        .spacing(8)
        .align_y(Alignment::Center);

        if is_mine && !moment.warms.is_empty() {
            actions = actions.push(
                text(format!("{} warm", moment.warms.len()))
                    .size(12)
                    .color(theme::accent_soft()),
            );
        }
        body_col = body_col.push(actions);

        if is_mine && !moment.warms.is_empty() {
            let who = moment
                .warms
                .iter()
                .map(|w| format!("@{}", w.handle))
                .collect::<Vec<_>>()
                .join(", ");
            body_col = body_col.push(
                text(format!("Warmed by {who}"))
                    .size(12)
                    .color(theme::muted()),
            );
        }

        if !moment.text.is_empty() {
            body_col = body_col.push(
                row![
                    self.clickable_handle(
                        moment.author_id.clone(),
                        &moment.author_handle,
                        13,
                        theme::ink()
                    ),
                    text(moment.text.as_str()).size(14).color(theme::ink()),
                ]
                .spacing(8)
                .align_y(Alignment::Start),
            );
        }

        for cm in &moment.comments {
            let mut r = row![
                self.clickable_handle(
                    cm.author_id.clone(),
                    &cm.author_handle,
                    12,
                    theme::accent_soft()
                ),
                text(cm.text.as_str())
                    .size(13)
                    .color(theme::ink())
                    .width(Length::Fill),
            ]
            .spacing(6)
            .align_y(Alignment::Center);
            if is_mine || cm.author_id == self.snap.user_id {
                r = r.push(
                    button(icons::render(Icon::Close, 12.0, theme::muted()))
                        .on_press(Message::DeleteComment(moment.id.clone(), cm.id.clone()))
                        .style(theme::ghost_button)
                        .padding(3),
                );
            }
            body_col = body_col.push(r);
        }

        if self.comment_target.as_deref() == Some(moment.id.as_str()) {
            body_col = body_col.push(
                row![
                    text_input("Add a reply...", &self.comment_draft)
                        .on_input(Message::CommentDraft)
                        .on_submit(Message::SubmitComment(moment.clone()))
                        .style(theme::frost_input)
                        .padding(9)
                        .width(Length::Fill),
                    button(text(self.t(TextKey::Post)).size(12))
                        .on_press(Message::SubmitComment(moment.clone()))
                        .style(theme::primary_button)
                        .padding([9, 14]),
                ]
                .spacing(8),
            );
        }

        card = card.push(body_col);
        container(card)
            .width(Length::Fill)
            .style(theme::post_card)
            .into()
    }

    fn view_home_right_rail(&self) -> Element<'_, Message> {
        let me_card = button(
            row![
                self.avatar_widget(&self.snap.user_id, &self.snap.display_name, 44.0),
                column![
                    text(self.snap.display_name.as_str())
                        .size(14)
                        .color(theme::ink()),
                    text(format!("@{}", self.snap.handle))
                        .size(12)
                        .color(theme::muted()),
                ]
                .spacing(2)
                .width(Length::Fill),
            ]
            .spacing(12)
            .align_y(Alignment::Center),
        )
        .on_press(Message::Navigate(Route::Profile))
        .padding(12)
        .width(Length::Fill)
        .style(theme::conv_row_button(false));

        let mut circle_col = column![
            row![
                text(self.t(TextKey::YourCircle))
                    .size(13)
                    .color(theme::muted())
                    .width(Length::Fill),
                button(text(self.t(TextKey::Friends)).size(12).color(theme::accent_soft()))
                    .on_press(Message::Navigate(Route::Friends))
                    .style(theme::ghost_button)
                    .padding([2, 4]),
            ]
            .align_y(Alignment::Center),
        ]
        .spacing(8);

        let mut shown = 0usize;
        for f in self
            .snap
            .friends
            .iter()
            .filter(|f| f.online)
            .chain(self.snap.friends.iter().filter(|f| !f.online))
        {
            if shown >= 6 {
                break;
            }
            shown += 1;
            let status_txt = self.presence_label(f.online, f.last_seen_at.as_deref());
            circle_col = circle_col.push(
                row![
                    button(self.avatar_with_dot(&f.id, &f.display_name, 34.0, f.online))
                        .on_press(Message::OpenUserProfile(f.id.clone()))
                        .padding(0)
                        .style(theme::ghost_button),
                    button(
                        column![
                            text(f.display_name.as_str()).size(13).color(theme::ink()),
                            text(status_txt).size(11).color(if f.online {
                                theme::success()
                            } else {
                                theme::muted()
                            }),
                        ]
                        .spacing(1),
                    )
                    .on_press(Message::OpenUserProfile(f.id.clone()))
                    .style(theme::ghost_button)
                    .padding([2, 4])
                    .width(Length::Fill),
                    button(icons::render(Icon::Message, 14.0, theme::accent_soft()))
                        .on_press(Message::StartDm(f.clone()))
                        .style(theme::ghost_button)
                        .padding(6),
                ]
                .spacing(8)
                .align_y(Alignment::Center),
            );
        }
        if shown == 0 {
            circle_col = circle_col.push(
                text(self.t(TextKey::NoFriends))
                    .size(12)
                    .color(theme::muted()),
            );
        }

        let mut plans_col = column![
            row![
                text(self.t(TextKey::UpcomingPlans))
                    .size(13)
                    .color(theme::muted())
                    .width(Length::Fill),
                button(text(self.t(TextKey::Plans)).size(12).color(theme::accent_soft()))
                    .on_press(Message::Navigate(Route::Plans))
                    .style(theme::ghost_button)
                    .padding([2, 4]),
            ]
            .align_y(Alignment::Center),
        ]
        .spacing(8);

        if self.snap.plans.is_empty() {
            plans_col = plans_col.push(
                text(self.t(TextKey::NoPlans))
                    .size(12)
                    .color(theme::muted()),
            );
        } else {
            for p in self.snap.plans.iter().take(3) {
                plans_col = plans_col.push(
                    container(
                        column![
                            text(p.title.as_str()).size(13).color(theme::ink()),
                            text(format!("{} going", p.going_count))
                                .size(11)
                                .color(theme::accent_soft()),
                        ]
                        .spacing(2),
                    )
                    .width(Length::Fill)
                    .padding(10)
                    .style(theme::elevated_card),
                );
            }
        }

        let rail = column![
            container(me_card).style(theme::surface_card),
            container(circle_col).padding(14).style(theme::surface_card),
            container(plans_col).padding(14).style(theme::surface_card),
        ]
        .spacing(14)
        .padding([18, 16])
        .width(Length::Fixed(296.0));

        scrollable(rail).height(Length::Fill).into()
    }

    fn view_messages_split<'a>(&'a self, active_cid: Option<&'a str>) -> Element<'a, Message> {
        let q = self.search_chats.to_lowercase();
        let mut conv_list = column![].spacing(4).padding([8, 10]);
        let mut shown = 0usize;
        for conv in &self.snap.conversations {
            if !q.is_empty()
                && !conv.title.to_lowercase().contains(&q)
                && !conv.preview.to_lowercase().contains(&q)
                && !conv.subtitle.to_lowercase().contains(&q)
            {
                continue;
            }
            shown += 1;
            let is_active = active_cid == Some(conv.id.as_str());
            let av_uid = conv.other_user_id.as_deref().unwrap_or(&conv.id);
            let avatar_el = if conv.conv_type == "dm" {
                self.avatar_with_dot(av_uid, &conv.title, 44.0, conv.online)
            } else {
                self.avatar_widget(av_uid, &conv.title, 44.0)
            };
            let status_sub = if conv.conv_type == "dm" {
                self.presence_label(conv.online, conv.last_seen_at.as_deref())
            } else {
                conv.subtitle.clone()
            };
            let mut right_meta = column![].spacing(4).align_x(Alignment::End);
            if conv.unread > 0 {
                right_meta = right_meta.push(
                    container(text(format!("{}", conv.unread)).size(11).color(theme::on_accent()))
                        .padding([2, 7])
                        .style(theme::pill_badge),
                );
            }
            let preview_short: String = conv.preview.chars().take(30).collect();
            let row_btn = button(
                row![
                    avatar_el,
                    column![
                        text(conv.title.as_str()).size(14).color(theme::ink()),
                        text(preview_short).size(12).color(theme::muted()),
                        text(status_sub).size(10).color(if conv.online {
                            theme::success()
                        } else {
                            theme::muted()
                        }),
                    ]
                    .spacing(2)
                    .width(Length::Fill),
                    right_meta,
                ]
                .spacing(10)
                .align_y(Alignment::Center),
            )
            .on_press(Message::Navigate(Route::Thread(conv.id.clone())))
            .width(Length::Fill)
            .padding([9, 10])
            .style(theme::conv_row_button(is_active));
            conv_list = conv_list.push(row_btn);
        }
        if shown == 0 {
            conv_list = conv_list.push(
                container(
                    text(self.t(TextKey::NoConversations))
                        .size(13)
                        .color(theme::muted()),
                )
                .padding(16),
            );
        }

        let inbox_header = column![
            row![
                text(self.t(TextKey::Messages))
                    .size(19)
                    .color(theme::ink())
                    .width(Length::Fill),
                button(icons::render(Icon::Link, 15.0, theme::ink()))
                    .on_press(Message::Navigate(Route::JoinInvite))
                    .style(theme::soft_button)
                    .padding([6, 8]),
                button(icons::render(Icon::PlusSquare, 15.0, theme::on_accent()))
                    .on_press(Message::Navigate(Route::CreateCrew))
                    .style(theme::primary_button)
                    .padding([6, 8]),
            ]
            .spacing(6)
            .align_y(Alignment::Center),
            text_input(self.t(TextKey::SearchConversations), &self.search_chats)
                .on_input(Message::SearchChats)
                .style(theme::frost_input)
                .padding([8, 12]),
        ]
        .spacing(10)
        .padding([14, 12]);

        let inbox_pane = container(column![
            inbox_header,
            scrollable(conv_list).height(Length::Fill),
        ])
        .width(Length::Fixed(320.0))
        .height(Length::Fill)
        .style(theme::inbox_pane_style);

        let right_pane: Element<'_, Message> = if let Some(cid) = active_cid {
            self.view_thread_pane(cid)
        } else {
            container(
                column![
                    container(icons::render(Icon::Message, 38.0, theme::accent()))
                        .width(Length::Fixed(82.0))
                        .height(Length::Fixed(82.0))
                        .center_x(Length::Fixed(82.0))
                        .center_y(Length::Fixed(82.0))
                        .style(theme::ember_ring_add),
                    text(self.t(TextKey::YourMessages))
                        .size(20)
                        .color(theme::ink()),
                    text(self.t(TextKey::MessagesHint))
                        .size(13)
                        .color(theme::muted()),
                    button(text(self.t(TextKey::NewCrew)).size(13))
                        .on_press(Message::Navigate(Route::CreateCrew))
                        .style(theme::primary_button)
                        .padding([9, 18]),
                ]
                .spacing(12)
                .align_x(Alignment::Center),
            )
            .width(Length::Fill)
            .height(Length::Fill)
            .center_x(Length::Fill)
            .center_y(Length::Fill)
            .into()
        };

        row![inbox_pane, right_pane]
            .width(Length::Fill)
            .height(Length::Fill)
            .into()
    }

    fn view_thread_pane<'a>(&'a self, cid: &'a str) -> Element<'a, Message> {
        let conv = self.snap.conversations.iter().find(|c| c.id == cid);
        let title = conv.map(|c| c.title.as_str()).unwrap_or("Conversation");
        let is_crew = conv.map(|c| c.conv_type == "crew").unwrap_or(false);
        let peer_id = conv.and_then(|c| c.other_user_id.clone());
        let peer_member = conv.and_then(|c| c.members.iter().find(|m| m.id != self.snap.user_id));
        let subtitle = if let Some(c) = conv {
            if is_crew {
                c.subtitle.clone()
            } else {
                let st = self.presence_label(c.online, c.last_seen_at.as_deref());
                format!("{} | {st}", c.subtitle)
            }
        } else {
            String::new()
        };

        let last_mine_idx = self.messages.iter().rposition(|m| m.mine && !m.deleted);
        let peer_last_read: Option<&str> = if !is_crew {
            peer_member.and_then(|m| m.last_read_at.as_deref())
        } else {
            conv.and_then(|c| {
                c.members
                    .iter()
                    .filter(|m| m.id != self.snap.user_id)
                    .filter_map(|m| m.last_read_at.as_deref())
                    .max_by(|a, b| time_util::compare_iso(a, b))
            })
        };

        let q = self.search_messages.to_lowercase();
        let mut messages_col = column![].spacing(10).padding(18);
        if self.messages_next_token.is_some() && q.is_empty() {
            messages_col = messages_col.push(
                container(
                    button(text(self.t(TextKey::LoadOlder)).size(12))
                        .on_press(Message::LoadOlderMessages(cid.to_string()))
                        .style(theme::soft_button)
                        .padding([6, 14]),
                )
                .width(Length::Fill)
                .center_x(Length::Fill),
            );
        }

        for (idx, m) in self.messages.iter().enumerate() {
            if !q.is_empty() && !m.text.to_lowercase().contains(&q) {
                continue;
            }
            let mut inner = column![].spacing(4);
            if !m.mine && is_crew {
                if let Some(sid) = &m.sender_id {
                    inner = inner.push(self.clickable_handle(
                        sid.clone(),
                        &m.sender_handle,
                        11,
                        theme::accent(),
                    ));
                } else {
                    inner = inner.push(
                        text(format!("@{}", m.sender_handle))
                            .size(11)
                            .color(theme::accent()),
                    );
                }
            }
            if let Some(rid) = &m.reply_to_id {
                if let Some(orig) = self.messages.iter().find(|x| &x.id == rid) {
                    let quote: String = message_preview_snippet(orig).chars().take(48).collect();
                    inner = inner.push(
                        container(text(format!("> {quote}")).size(11).color(theme::muted()))
                            .padding([3, 8])
                            .style(theme::surface_card),
                    );
                }
            }
            if let Some(mid) = &m.media_id {
                let kind_str = m.media_kind.as_deref().unwrap_or("file");
                let name_val = m.media_name.clone().unwrap_or_else(|| "vesten-photo.jpg".to_string());
                if kind_str == "sticker" {
                    if let Some(h) = self.media_handles.get(mid) {
                        inner = inner.push(
                            iced_image(h.clone())
                                .width(Length::Fixed(140.0))
                                .height(Length::Fixed(140.0))
                                .content_fit(iced::ContentFit::Contain),
                        );
                    } else {
                        inner = inner.push(
                            container(text("Buffering sticker...").size(12).color(theme::muted()))
                                .padding([24, 18])
                                .style(theme::surface_card),
                        );
                    }
                } else if let Some(h) = self.media_handles.get(mid) {
                    inner = inner.push(
                        button(
                            iced_image(h.clone())
                                .width(Length::Fixed(280.0))
                                .height(Length::Fixed(200.0))
                                .content_fit(iced::ContentFit::Cover)
                                .border_radius(Radius::from(12.0)),
                        )
                        .on_press(Message::OpenImageViewer(mid.clone()))
                        .padding(0)
                        .style(theme::ghost_button),
                    );
                    if m.pending {
                        inner = inner.push(
                            row![
                                icons::render(Icon::Refresh, 12.0, theme::accent()),
                                text("Encrypting & uploading photo...").size(11).color(theme::muted()),
                            ]
                            .spacing(6)
                            .align_y(Alignment::Center),
                        );
                    } else {
                        inner = inner.push(
                            row![
                                button(
                                    row![
                                        icons::render(Icon::Download, 12.0, theme::ink()),
                                        text("Save").size(11).color(theme::ink()),
                                    ]
                                    .spacing(4)
                                    .align_y(Alignment::Center),
                                )
                                .on_press(Message::SaveImage(cid.to_string(), mid.clone(), name_val.clone()))
                                .style(theme::soft_button)
                                .padding([4, 8]),
                            ]
                            .spacing(6),
                        );
                    }
                } else if self.media_failed.contains(mid) {
                    inner = inner.push(
                        container(
                            column![
                                text("Image preview unavailable").size(12).color(theme::ink()),
                                row![
                                    button(text("Open").size(11).color(theme::accent()))
                                        .on_press(Message::OpenMediaExternal(cid.to_string(), mid.clone(), name_val.clone()))
                                        .style(theme::soft_button)
                                        .padding([4, 10]),
                                    button(text("Save").size(11).color(theme::ink()))
                                        .on_press(Message::SaveImage(cid.to_string(), mid.clone(), name_val.clone()))
                                        .style(theme::soft_button)
                                        .padding([4, 10]),
                                ]
                                .spacing(6),
                            ]
                            .spacing(6),
                        )
                        .padding([12, 14])
                        .style(theme::surface_card),
                    );
                } else if kind_str == "image" {
                    inner = inner.push(
                        container(
                            row![
                                icons::render(Icon::Refresh, 14.0, theme::accent()),
                                text(if m.pending { "Encrypting & uploading photo..." } else { "Buffering photo..." })
                                    .size(12)
                                    .color(theme::muted()),
                            ]
                            .spacing(8)
                            .align_y(Alignment::Center),
                        )
                        .width(Length::Fixed(240.0))
                        .padding([28, 16])
                        .style(theme::surface_card),
                    );
                } else {
                    let is_video = kind_str == "video";
                    let is_voice = kind_str == "voice" || kind_str == "audio";
                    if is_video || is_voice {
                        let label = if m.pending && is_video {
                            "Uploading video...".to_string()
                        } else if m.pending && is_voice {
                            "Sending voice note...".to_string()
                        } else if is_video {
                            format!("Play video: {name_val}")
                        } else {
                            "Play voice note".to_string()
                        };
                        let icon = if m.pending { Icon::Refresh } else { Icon::Play };
                        let mut media_row = row![
                            button(
                                row![
                                    icons::render(icon, 13.0, theme::accent()),
                                    text(label).size(12).color(theme::accent()),
                                ]
                                .spacing(7)
                                .align_y(Alignment::Center),
                            )
                            .on_press_maybe((!m.pending).then(|| {
                                Message::OpenMediaExternal(
                                    cid.to_string(),
                                    mid.clone(),
                                    name_val.clone(),
                                )
                            }))
                            .style(theme::soft_button)
                            .padding([8, 12]),
                        ]
                        .spacing(6)
                        .align_y(Alignment::Center);
                        if !m.pending && is_video {
                            media_row = media_row.push(
                                button(
                                    row![
                                        icons::render(Icon::Download, 12.0, theme::ink()),
                                        text("Save").size(11).color(theme::ink()),
                                    ]
                                    .spacing(4)
                                    .align_y(Alignment::Center),
                                )
                                .on_press(Message::SaveFile(
                                    cid.to_string(),
                                    mid.clone(),
                                    name_val,
                                ))
                                .style(theme::soft_button)
                                .padding([8, 10]),
                            );
                        }
                        inner = inner.push(media_row);
                    } else {
                        let size_text = m
                            .media_size
                            .filter(|s| *s > 0)
                            .map(format_file_bytes)
                            .unwrap_or_else(|| "Encrypted file".to_string());
                        let mut file_actions = row![
                            button(
                                row![
                                    icons::render(Icon::Download, 12.0, Color::WHITE),
                                    text(if m.pending { "Uploading..." } else { "Download" })
                                        .size(11)
                                        .color(Color::WHITE),
                                ]
                                .spacing(5)
                                .align_y(Alignment::Center),
                            )
                            .on_press_maybe((!m.pending).then(|| {
                                Message::SaveFile(cid.to_string(), mid.clone(), name_val.clone())
                            }))
                            .style(theme::primary_button)
                            .padding([6, 12]),
                        ]
                        .spacing(6)
                        .align_y(Alignment::Center);
                        if !m.pending && !is_executable_filename(&name_val) {
                            file_actions = file_actions.push(
                                button(text("Open").size(11).color(theme::ink()))
                                    .on_press(Message::OpenMediaExternal(
                                        cid.to_string(),
                                        mid.clone(),
                                        name_val.clone(),
                                    ))
                                    .style(theme::soft_button)
                                    .padding([6, 10]),
                            );
                        }
                        inner = inner.push(
                            container(
                                column![
                                    row![
                                        icons::render(Icon::Download, 16.0, theme::accent()),
                                        column![
                                            text(name_val).size(12).color(theme::ink()),
                                            text(size_text).size(10).color(theme::muted()),
                                        ]
                                        .spacing(2),
                                    ]
                                    .spacing(8)
                                    .align_y(Alignment::Center),
                                    file_actions,
                                ]
                                .spacing(8),
                            )
                            .padding([10, 12])
                            .style(theme::surface_card),
                        );
                    }
                }
            }
            if m.forwarded && !m.deleted {
                inner = inner.push(text("Forwarded").size(10).color(theme::muted()));
            }
            if !m.text.is_empty() {
                let chat_font = self
                    .chat_themes
                    .get(cid)
                    .and_then(|t| t.font_size)
                    .unwrap_or(self.bubbles.font_size);
                inner = inner.push(
                    text(format!(
                        "{}{}",
                        m.text,
                        if m.edited { " (edited)" } else { "" }
                    ))
                    .size(chat_font),
                );
                let urls = extract_message_urls(&m.text);
                if !urls.is_empty() {
                    let mut url_col = column![].spacing(4);
                    for u in urls {
                        let label = u
                            .trim_start_matches("https://")
                            .trim_start_matches("http://")
                            .split('/')
                            .next()
                            .unwrap_or("link")
                            .to_string();
                        url_col = url_col.push(
                            row![
                                button(
                                    row![
                                        icons::render(Icon::Link, 11.0, theme::accent()),
                                        text(format!("Open {label}")).size(11).color(theme::accent()),
                                    ]
                                    .spacing(4)
                                    .align_y(Alignment::Center),
                                )
                                .on_press(Message::OpenUrl(u.clone()))
                                .style(theme::soft_button)
                                .padding([3, 8]),
                                button(text("Copy link").size(10).color(theme::ink()))
                                    .on_press(Message::CopyText(u, "Link copied.".to_string()))
                                    .style(theme::soft_button)
                                    .padding([3, 7]),
                            ]
                            .spacing(4)
                            .align_y(Alignment::Center),
                        );
                    }
                    inner = inner.push(url_col);
                }
            }

            let time_str = time_util::format_clock_hm(&m.created_at);
            let mut action_bar = row![].spacing(4).align_y(Alignment::Center);
            if !time_str.is_empty() {
                action_bar = action_bar.push(text(time_str).size(10).color(theme::muted()));
            }
            if !m.deleted {
                action_bar = action_bar
                    .push(
                        button(icons::render(Icon::Reply, 12.0, theme::muted()))
                            .on_press(Message::SetReplyTo(Some(m.clone())))
                            .style(theme::ghost_button)
                            .padding([2, 5]),
                    )
                    .push(
                        button(text("Copy").size(10).color(theme::muted()))
                            .on_press(Message::CopyText(
                                if !m.text.trim().is_empty() {
                                    m.text.clone()
                                } else {
                                    m.media_name.clone().unwrap_or_default()
                                },
                                "Copied.".to_string(),
                            ))
                            .style(theme::ghost_button)
                            .padding([2, 5]),
                    )
                    .push(
                        button(text("Pin").size(10).color(theme::muted()))
                            .on_press(Message::TogglePinMessage(
                                cid.to_string(),
                                if conv.and_then(|c| c.pinned_message_id.as_deref()) == Some(m.id.as_str()) {
                                    None
                                } else {
                                    Some(m.id.clone())
                                },
                            ))
                            .style(theme::ghost_button)
                            .padding([2, 5]),
                    )
                    .push(
                        button(text("Fwd").size(10).color(theme::muted()))
                            .on_press(Message::StartForwardMessage(Some(m.clone())))
                            .style(theme::ghost_button)
                            .padding([2, 5]),
                    )
                    .push(
                        button(text("♥").size(11))
                            .on_press(Message::ToggleReaction(m.clone(), "♥".to_string()))
                            .style(theme::ghost_button)
                            .padding([2, 5]),
                    )
                    .push(
                        button(text("👍").size(11))
                            .on_press(Message::ToggleReaction(m.clone(), "👍".to_string()))
                            .style(theme::ghost_button)
                            .padding([2, 5]),
                    );
                if m.mine && m.kind == "text" {
                    action_bar = action_bar.push(
                        button(icons::render(Icon::Edit, 12.0, theme::muted()))
                            .on_press(Message::StartEditMessage(m.clone()))
                            .style(theme::ghost_button)
                            .padding([2, 5]),
                    );
                }
                if m.mine {
                    action_bar = action_bar.push(
                        button(icons::render(Icon::Trash, 12.0, theme::danger()))
                            .on_press(Message::DeleteMessage(m.id.clone()))
                            .style(theme::ghost_button)
                            .padding([2, 5]),
                    );
                }
            }

            let ct = self.chat_themes.get(cid);
            let ct_rad = ct.and_then(|t| t.radius).unwrap_or(self.bubbles.radius);
            let ct_out = ct
                .and_then(|t| t.outgoing.as_deref())
                .and_then(theme::parse_hex_color);
            let ct_in = ct
                .and_then(|t| t.incoming.as_deref())
                .and_then(theme::parse_hex_color);
            let mine_flag = m.mine;
            let failed_flag = m.failed;
            let bubble = container(inner)
                .padding([10, 14])
                .max_width(500)
                .style(move |th: &Theme| {
                    if mine_flag && failed_flag {
                        theme::bubble_mine_failed(th)
                    } else if mine_flag {
                        let mut st = theme::bubble_mine(th);
                        if let Some(bg) = ct_out {
                            st.background = Some(Background::Color(bg));
                            st.border.color = bg;
                            st.text_color = Some(Color::WHITE);
                        }
                        st.border.radius = Radius::from(ct_rad.clamp(6.0, 24.0));
                        st
                    } else {
                        let mut st = theme::bubble_other(th);
                        if let Some(bg) = ct_in {
                            st.background = Some(Background::Color(bg));
                        }
                        st.border.radius = Radius::from(ct_rad.clamp(6.0, 24.0));
                        st
                    }
                });

            let mut block = column![bubble].spacing(3).align_x(if m.mine {
                Alignment::End
            } else {
                Alignment::Start
            });

            if !m.reactions.is_empty() {
                let mut react_row = row![].spacing(4);
                for r in &m.reactions {
                    react_row = react_row.push(
                        container(text(r.emoji.as_str()).size(11))
                            .padding([2, 7])
                            .style(theme::reaction_pill),
                    );
                }
                block = block.push(react_row);
            }

            block = block.push(action_bar);

            if m.mine && !m.deleted {
                let is_seen = peer_last_read
                    .map(|read_iso| time_util::compare_iso(read_iso, &m.created_at) != Ordering::Less)
                    .unwrap_or(false);
                let is_delivered = !is_seen && m.delivered_at.is_some();
                let seen_blue = Color::from_rgb8(92, 214, 255);
                let receipt = if m.failed {
                    row![
                        icons::render(Icon::Clock, 11.0, theme::danger()),
                        text("Queued offline").size(11).color(theme::danger()),
                        button(text("Retry").size(11).color(theme::accent()))
                            .on_press(Message::RetryMessage(cid.to_string(), m.clone()))
                            .style(theme::ghost_button)
                            .padding([1, 6]),
                    ]
                    .spacing(4)
                    .align_y(Alignment::Center)
                } else if m.pending {
                    let mut r = row![icons::render(Icon::Star, 11.0, theme::muted())]
                        .spacing(3)
                        .align_y(Alignment::Center);
                    if last_mine_idx == Some(idx) {
                        r = r.push(text(self.t(TextKey::Sending)).size(11).color(theme::muted()));
                    }
                    r
                } else if is_seen {
                    let mut r = row![
                        icons::render(Icon::StarFilled, 11.0, seen_blue),
                        icons::render(Icon::StarFilled, 11.0, seen_blue),
                    ]
                    .spacing(2)
                    .align_y(Alignment::Center);
                    if last_mine_idx == Some(idx) {
                        let st = peer_last_read.map(time_util::format_seen_time).unwrap_or_default();
                        let label = if st.is_empty() {
                            self.t(TextKey::Seen).to_string()
                        } else {
                            format!("{} {st}", self.t(TextKey::Seen))
                        };
                        r = r.push(text(label).size(11).color(seen_blue));
                    }
                    r
                } else if is_delivered {
                    let mut r = row![
                        icons::render(Icon::StarFilled, 11.0, theme::muted()),
                        icons::render(Icon::StarFilled, 11.0, theme::muted()),
                    ]
                    .spacing(2)
                    .align_y(Alignment::Center);
                    if last_mine_idx == Some(idx) {
                        r = r.push(text("Delivered").size(11).color(theme::muted()));
                    }
                    r
                } else {
                    let mut r = row![icons::render(Icon::StarFilled, 11.0, theme::muted())]
                        .spacing(3)
                        .align_y(Alignment::Center);
                    if last_mine_idx == Some(idx) {
                        r = r.push(text(self.t(TextKey::Sent)).size(11).color(theme::muted()));
                    }
                    r
                };
                block = block.push(receipt);
            }

            let line = if m.mine {
                row![Space::new().width(Length::Fill), block]
            } else {
                let av = if let Some(sid) = m.sender_id.clone() {
                    self.clickable_avatar(sid, &m.sender_handle, 28.0)
                } else {
                    self.avatar_widget(&m.id, &m.sender_handle, 28.0)
                };
                row![
                    av,
                    block,
                    Space::new().width(Length::Fill),
                ]
                .spacing(8)
                .align_y(Alignment::End)
            };
            messages_col = messages_col.push(line);
        }

        let mut bottom = column![];
        if let Some(fwd) = &self.forward_msg {
            let mut fwd_row = row![
                text("Forward to:").size(12).color(theme::ink()),
            ]
            .spacing(6)
            .align_y(Alignment::Center);
            for target in self.snap.conversations.iter().filter(|c| c.id != cid).take(5) {
                fwd_row = fwd_row.push(
                    button(text(target.title.as_str()).size(11))
                        .on_press(Message::ForwardMessageTo(target.id.clone(), fwd.clone()))
                        .style(theme::soft_button)
                        .padding([4, 8]),
                );
            }
            fwd_row = fwd_row.push(
                button(text("Cancel").size(11))
                    .on_press(Message::StartForwardMessage(None))
                    .style(theme::ghost_button)
                    .padding([4, 8]),
            );
            bottom = bottom.push(
                container(fwd_row)
                    .padding([8, 16])
                    .width(Length::Fill)
                    .style(theme::elevated_card),
            );
        }
        if let Some(pinned_id) = conv.and_then(|c| c.pinned_message_id.as_deref()) {
            if let Some(pm) = self.messages.iter().find(|x| x.id == pinned_id) {
                let preview: String = pm.text.chars().take(60).collect();
                bottom = bottom.push(
                    container(
                        row![
                            text(format!("Pinned: {preview}"))
                                .size(12)
                                .color(theme::accent())
                                .width(Length::Fill),
                            button(icons::render(Icon::Close, 13.0, theme::muted()))
                                .on_press(Message::TogglePinMessage(cid.to_string(), None))
                                .style(theme::ghost_button)
                                .padding([2, 6]),
                        ]
                        .spacing(8)
                        .align_y(Alignment::Center),
                    )
                    .padding([6, 16])
                    .width(Length::Fill)
                    .style(theme::surface_card),
                );
            }
        }
        if self.edit_msg_id.is_some() {
            bottom = bottom.push(
                container(
                    row![
                        text_input("Edit message", &self.edit_msg_draft)
                            .on_input(Message::EditMessageDraft)
                            .style(theme::frost_input)
                            .padding(8)
                            .width(Length::Fill),
                        button(text(self.t(TextKey::Save)).size(12))
                            .on_press(Message::SubmitEditMessage)
                            .style(theme::primary_button)
                            .padding([8, 12]),
                        button(text(self.t(TextKey::Cancel)).size(12))
                            .on_press(Message::CancelEditMessage)
                            .style(theme::soft_button)
                            .padding([8, 12]),
                    ]
                    .spacing(8),
                )
                .padding([8, 16])
                .style(theme::elevated_card),
            );
        }
        if let Some(r) = &self.reply_target {
            let preview: String = r.text.chars().take(48).collect();
            bottom = bottom.push(
                container(
                    row![
                        icons::render(Icon::Reply, 13.0, theme::accent()),
                        text(format!("@{}: {preview}", r.sender_handle))
                            .size(12)
                            .color(theme::ink())
                            .width(Length::Fill),
                        button(icons::render(Icon::Close, 14.0, theme::muted()))
                            .on_press(Message::SetReplyTo(None))
                            .style(theme::ghost_button)
                            .padding([2, 6]),
                    ]
                    .spacing(8)
                    .align_y(Alignment::Center),
                )
                .padding([8, 16])
                .style(theme::elevated_card),
            );
        }

        if self.is_offline || self.media_uploading > 0 {
            let status_copy = if self.media_uploading > 0 {
                if self.media_uploading == 1 {
                    "Encrypting & uploading photo...".to_string()
                } else {
                    format!("Uploading {} items...", self.media_uploading)
                }
            } else if !self.outbox.is_empty() {
                format!("Offline. {} queued message(s) will send when reconnected.", self.outbox.len())
            } else {
                "Offline. Showing cached messages.".to_string()
            };
            bottom = bottom.push(
                container(
                    row![
                        icons::render(
                            if self.media_uploading > 0 { Icon::Refresh } else { Icon::Clock },
                            13.0,
                            theme::accent(),
                        ),
                        text(status_copy).size(12).color(theme::muted()),
                    ]
                    .spacing(6)
                    .align_y(Alignment::Center),
                )
                .padding([6, 16])
                .width(Length::Fill)
                .style(theme::elevated_card),
            );
        }

        if self.voice_recorder.is_recording() {
            let secs = self
                .voice_started
                .map(|t| t.elapsed().as_secs())
                .unwrap_or(0);
            let rec_label = format!("{:02}:{:02}", secs / 60, secs % 60);
            bottom = bottom.push(
                container(
                    row![
                        button(icons::render(Icon::Close, 15.0, theme::danger()))
                            .on_press(Message::CancelVoiceRecording)
                            .style(theme::soft_button)
                            .padding([10, 12]),
                        container(
                            row![
                                text("Recording voice note").size(13).color(theme::ink()),
                                Space::new().width(Length::Fill),
                                text(rec_label).size(13).color(theme::accent()),
                            ]
                            .align_y(Alignment::Center),
                        )
                        .padding([10, 14])
                        .width(Length::Fill)
                        .style(theme::elevated_card),
                        button(
                            row![
                                icons::render(Icon::Send, 15.0, theme::on_accent()),
                                text("Send").size(13),
                            ]
                            .spacing(6)
                            .align_y(Alignment::Center),
                        )
                        .on_press(Message::StopAndSendVoiceRecording)
                        .style(theme::primary_button)
                        .padding([10, 16]),
                    ]
                    .spacing(10)
                    .align_y(Alignment::Center),
                )
                .padding([12, 16])
                .width(Length::Fill)
                .style(theme::header_style),
            );
        } else {
            bottom = bottom.push(
                container(
                    row![
                        button(text("Sticker").size(11).color(theme::accent()))
                            .on_press(Message::PickAndSendSticker(cid.to_string()))
                            .style(theme::soft_button)
                            .padding([10, 10]),
                        button(icons::render(Icon::Image, 16.0, theme::accent()))
                            .on_press(Message::PickChatImage)
                            .style(theme::soft_button)
                            .padding([10, 11]),
                        button(icons::render(Icon::Video, 16.0, theme::accent()))
                            .on_press(Message::PickChatVideo)
                            .style(theme::soft_button)
                            .padding([10, 11]),
                        button(icons::render(Icon::Paperclip, 16.0, theme::ink()))
                            .on_press(Message::PickChatAttachment)
                            .style(theme::soft_button)
                            .padding([10, 11]),
                        text_input(self.t(TextKey::MessagePlaceholder), &self.draft_message)
                            .on_input(Message::DraftMessage)
                            .on_submit(Message::SendMessage)
                            .style(theme::frost_input)
                            .padding(11)
                            .width(Length::Fill),
                        if self.draft_message.trim().is_empty() {
                            button(
                                row![
                                    icons::render(Icon::Mic, 15.0, theme::on_accent()),
                                    text("Voice").size(13),
                                ]
                                .spacing(6)
                                .align_y(Alignment::Center),
                            )
                            .on_press(Message::StartVoiceRecording)
                            .style(theme::primary_button)
                            .padding([10, 14])
                        } else {
                            button(
                                row![
                                    icons::render(Icon::Send, 15.0, theme::on_accent()),
                                    text(self.t(TextKey::Send)).size(13),
                                ]
                                .spacing(6)
                                .align_y(Alignment::Center),
                            )
                            .on_press(Message::SendMessage)
                            .style(theme::primary_button)
                            .padding([10, 16])
                        },
                    ]
                    .spacing(8)
                    .align_y(Alignment::Center),
                )
                .padding([12, 16])
                .width(Length::Fill)
                .style(theme::header_style),
            );
        }

        let header_avatar: Element<'_, Message> = if let Some(pid) = peer_id.clone() {
            if is_crew {
                self.avatar_widget(cid, title, 36.0)
            } else {
                button(self.avatar_with_dot(
                    &pid,
                    title,
                    36.0,
                    conv.map(|c| c.online).unwrap_or(false),
                ))
                .on_press(Message::Navigate(Route::ChatInfo(cid.to_string())))
                .padding(0)
                .style(theme::ghost_button)
                .into()
            }
        } else {
            self.avatar_widget(cid, title, 36.0)
        };

        let title_block: Element<'_, Message> = if let (false, Some(_pid)) = (is_crew, peer_id) {
            button(
                column![
                    text(title).size(15).color(theme::ink()),
                    text(subtitle).size(11).color(if conv.map(|c| c.online).unwrap_or(false) {
                        theme::success()
                    } else {
                        theme::muted()
                    }),
                ]
                .spacing(1),
            )
            .on_press(Message::Navigate(Route::ChatInfo(cid.to_string())))
            .padding([2, 4])
            .style(theme::ghost_button)
            .into()
        } else {
            column![
                text(title).size(15).color(theme::ink()),
                text(subtitle).size(11).color(theme::muted()),
            ]
            .spacing(1)
            .into()
        };

        let mut header = row![
            header_avatar,
            container(title_block).width(Length::Fill),
            text_input(self.t(TextKey::SearchPlaceholder), &self.search_messages)
                .on_input(Message::SearchMessages)
                .style(theme::frost_input)
                .padding([7, 10])
                .width(Length::Fixed(165.0)),
            button(icons::render(Icon::Calendar, 15.0, theme::ink()))
                .on_press(Message::Navigate(Route::CreatePlan(cid.to_string())))
                .style(theme::soft_button)
                .padding([7, 10]),
        ]
        .spacing(10)
        .align_y(Alignment::Center);

        if is_crew {
            header = header.push(
                button(icons::render(
                    Icon::Info,
                    16.0,
                    if self.crew_drawer_open {
                        theme::accent()
                    } else {
                        theme::ink()
                    },
                ))
                .on_press(Message::ToggleCrewDrawer)
                .style(theme::nav_button(self.crew_drawer_open))
                .padding([7, 10]),
            );
        } else {
            header = header.push(
                button(icons::render(Icon::Info, 16.0, theme::accent()))
                    .on_press(Message::Navigate(Route::ChatInfo(cid.to_string())))
                    .style(theme::soft_button)
                    .padding([7, 10]),
            );
        }

        let thread_core = column![
            container(header)
                .padding([10, 16])
                .width(Length::Fill)
                .style(theme::header_style),
            scrollable(messages_col)
                .height(Length::Fill)
                .width(Length::Fill)
                .anchor_bottom(),
            bottom,
        ]
        .height(Length::Fill)
        .width(Length::Fill);

        if is_crew && self.crew_drawer_open {
            if let Some(c) = conv {
                return row![thread_core, self.view_crew_drawer(c)]
                    .width(Length::Fill)
                    .height(Length::Fill)
                    .into();
            }
        }
        thread_core.into()
    }

    fn view_crew_drawer<'a>(&'a self, conv: &'a ConversationVm) -> Element<'a, Message> {
        let cid = conv.id.as_str();
        let is_owner = conv.role == "owner";
        let mut col = column![
            row![
                text(self.t(TextKey::CrewInfo))
                    .size(16)
                    .color(theme::ink())
                    .width(Length::Fill),
                button(icons::render(Icon::Close, 16.0, theme::muted()))
                    .on_press(Message::ToggleCrewDrawer)
                    .style(theme::ghost_button)
                    .padding(4),
            ]
            .align_y(Alignment::Center),
            text_input("Crew name", &self.crew_name)
                .on_input(Message::CrewName)
                .style(theme::frost_input)
                .padding(9),
            text_input("Note", &self.crew_note)
                .on_input(Message::CrewNote)
                .style(theme::frost_input)
                .padding(9),
            button(text(self.t(TextKey::Save)).size(12))
                .on_press(Message::CrewMetaSave(cid.to_string()))
                .style(theme::primary_button)
                .padding([7, 14])
                .width(Length::Fill),
            text(format!("{} ({})", self.t(TextKey::CrewMembers), conv.members.len()))
                .size(13)
                .color(theme::muted()),
        ]
        .spacing(10)
        .padding(14);

        for m in &conv.members {
            let mut r = row![
                self.clickable_avatar(m.id.clone(), &m.handle, 28.0),
                column![
                    self.clickable_handle(m.id.clone(), &m.handle, 12, theme::ink()),
                    text(m.role.as_str()).size(10).color(theme::muted()),
                ]
                .width(Length::Fill),
            ]
            .spacing(8)
            .align_y(Alignment::Center);
            if is_owner && m.id != self.snap.user_id {
                r = r.push(
                    button(icons::render(Icon::Trash, 12.0, theme::danger()))
                        .on_press(Message::RemoveCrewMember(cid.to_string(), m.id.clone()))
                        .style(theme::ghost_button)
                        .padding(4),
                );
            }
            col = col.push(r);
        }

        col = col.push(
            button(text("Full Crew settings").size(12))
                .on_press(Message::Navigate(Route::CrewInfo(cid.to_string())))
                .style(theme::soft_button)
                .padding([7, 12])
                .width(Length::Fill),
        );

        container(scrollable(col))
            .width(Length::Fixed(272.0))
            .height(Length::Fill)
            .style(theme::drawer_style)
            .into()
    }

    fn view_create_crew(&self) -> Element<'_, Message> {
        let mut col = column![
            text_input("Crew name", &self.crew_name)
                .on_input(Message::CrewName)
                .style(theme::frost_input)
                .padding(11),
            text_input("Note (optional)", &self.crew_note)
                .on_input(Message::CrewNote)
                .style(theme::frost_input)
                .padding(11),
            text(self.t(TextKey::YourCircle))
                .size(13)
                .color(theme::muted()),
        ]
        .spacing(10)
        .padding(24)
        .width(Length::Fixed(560.0));
        for f in &self.snap.friends {
            let checked = self.crew_selected.contains(&f.id);
            let fid = f.id.clone();
            col = col.push(
                container(
                    row![
                        self.clickable_avatar(f.id.clone(), &f.display_name, 34.0),
                        checkbox(checked)
                            .label(format!("{} (@{})", f.display_name, f.handle))
                            .on_toggle(move |v| Message::ToggleCrewFriend(fid.clone(), v)),
                    ]
                    .spacing(10)
                    .align_y(Alignment::Center),
                )
                .width(Length::Fill)
                .padding(10)
                .style(theme::surface_card),
            );
        }
        col = col.push(
            button(text(self.t(TextKey::NewCrew)).size(14))
                .on_press(Message::SubmitCreateCrew)
                .style(theme::primary_button)
                .padding([10, 20]),
        );
        column![
            container(
                row![
                    button(icons::render(Icon::Back, 16.0, theme::ink()))
                        .on_press(Message::Navigate(Route::Chats))
                        .style(theme::soft_button)
                        .padding([6, 10]),
                    text(self.t(TextKey::NewCrew)).size(19).color(theme::ink()),
                ]
                .spacing(12)
                .align_y(Alignment::Center),
            )
            .padding([12, 20])
            .width(Length::Fill)
            .style(theme::header_style),
            scrollable(container(col).width(Length::Fill).center_x(Length::Fill))
                .height(Length::Fill),
        ]
        .height(Length::Fill)
        .into()
    }

    fn view_join_invite(&self) -> Element<'_, Message> {
        let mut col = column![
            text_input("Paste full invite link (with # key)", &self.invite_input)
                .on_input(Message::InviteLinkInput)
                .style(theme::frost_input)
                .padding(11),
            button(text("Check invite").size(13))
                .on_press(Message::PreviewInvite)
                .style(theme::soft_button)
                .padding([9, 16]),
        ]
        .spacing(12)
        .padding(24)
        .width(Length::Fixed(540.0));
        if let Some(InvitePreviewState::Loaded { preview, name, .. }) = &self.invite_preview {
            col = col.push(
                container(
                    column![
                        text(name.as_str()).size(18).color(theme::ink()),
                        text(format!("{} members", preview.member_count))
                            .size(13)
                            .color(theme::muted()),
                        button(text("Join Crew").size(13))
                            .on_press(Message::JoinInvite)
                            .style(theme::primary_button)
                            .padding([9, 16]),
                    ]
                    .spacing(8),
                )
                .padding(18)
                .width(Length::Fill)
                .style(theme::surface_card),
            );
        }
        column![
            container(
                row![
                    button(icons::render(Icon::Back, 16.0, theme::ink()))
                        .on_press(Message::Navigate(Route::Chats))
                        .style(theme::soft_button)
                        .padding([6, 10]),
                    text(self.t(TextKey::JoinInvite)).size(19).color(theme::ink()),
                ]
                .spacing(12)
                .align_y(Alignment::Center),
            )
            .padding([12, 20])
            .width(Length::Fill)
            .style(theme::header_style),
            container(col).width(Length::Fill).center_x(Length::Fill),
        ]
        .height(Length::Fill)
        .into()
    }

    fn view_chat_info<'a>(&'a self, cid: &'a str) -> Element<'a, Message> {
        let conv = self.snap.conversations.iter().find(|c| c.id == cid);
        let title = conv.map(|c| c.title.as_str()).unwrap_or("Chat");
        let peer_id = conv.and_then(|c| c.other_user_id.clone());
        let is_friend = peer_id
            .as_deref()
            .map(|pid| self.snap.friends.iter().any(|f| f.id == pid))
            .unwrap_or(false);
        let ct = self.chat_themes.get(cid);
        let active_radius = ct.and_then(|c| c.radius).unwrap_or(self.bubbles.radius);
        let active_font = ct.and_then(|c| c.font_size).unwrap_or(self.bubbles.font_size);

        let mut actions = row![].spacing(10).align_y(Alignment::Center);
        if let Some(pid) = peer_id.clone() {
            actions = actions.push(
                button(text("Open profile").size(12))
                    .on_press(Message::OpenUserProfile(pid.clone()))
                    .style(theme::soft_button)
                    .padding([8, 14]),
            );
            if is_friend {
                actions = actions.push(
                    button(text("Unfriend").size(12))
                        .on_press(Message::RemoveFriend(pid.clone()))
                        .style(theme::soft_button)
                        .padding([8, 14]),
                );
            }
            actions = actions.push(
                button(text("Block").size(12))
                    .on_press(Message::BlockUser(pid.clone()))
                    .style(theme::danger_button)
                    .padding([8, 14]),
            );
            actions = actions.push(
                button(text("Report").size(12))
                    .on_press(Message::ReportUser(pid, "Harassment".to_string()))
                    .style(theme::danger_button)
                    .padding([8, 14]),
            );
        }

        let presets: [(&str, Option<&str>, Option<&str>, Option<&str>); 6] = [
            ("Rose Gold", Some("#D89A8E"), Some("#241B1E"), Some("#120E0F")),
            ("Blush", Some("#B86F66"), Some("#F2E9E6"), Some("#FAF5F3")),
            ("Ocean", Some("#4B86B4"), Some("#1B2838"), Some("#0E1621")),
            ("Pine", Some("#4FA88B"), Some("#1D2824"), Some("#0E1412")),
            ("Dusk", Some("#C08497"), Some("#26202E"), Some("#141118")),
            ("Graphite", Some("#5C7CFA"), Some("#1E222B"), Some("#0F1115")),
        ];
        let mut preset_row = row![].spacing(8);
        for (name, out_h, in_h, bg_h) in presets {
            preset_row = preset_row.push(
                button(text(name).size(12))
                    .on_press(Message::SetChatThemePreset(
                        cid.to_string(),
                        out_h.map(String::from),
                        in_h.map(String::from),
                        bg_h.map(String::from),
                    ))
                    .style(theme::soft_button)
                    .padding([8, 12]),
            );
        }

        let mut corner_row = row![text("Corners").size(12).color(theme::muted()).width(Length::Fixed(68.0))]
            .spacing(8)
            .align_y(Alignment::Center);
        for (r, label) in [(8.0_f32, "Sharp"), (16.0_f32, "Rounded"), (22.0_f32, "Pill")] {
            let sel = (active_radius - r).abs() < 1.0;
            corner_row = corner_row.push(
                button(text(label).size(12))
                    .on_press(Message::SetChatThemeRadius(cid.to_string(), r))
                    .style(if sel { theme::primary_button } else { theme::soft_button })
                    .padding([6, 12]),
            );
        }

        let mut size_row = row![text("Text size").size(12).color(theme::muted()).width(Length::Fixed(68.0))]
            .spacing(8)
            .align_y(Alignment::Center);
        for (sz, label) in [(13_u32, "Small"), (14_u32, "Default"), (17_u32, "Large")] {
            let sel = active_font == sz;
            size_row = size_row.push(
                button(text(label).size(12))
                    .on_press(Message::SetChatThemeFontSize(cid.to_string(), sz))
                    .style(if sel { theme::primary_button } else { theme::soft_button })
                    .padding([6, 12]),
            );
        }

        let content = column![
            container(
                column![
                    self.avatar_widget(cid, title, 76.0),
                    text(title).size(20).color(theme::ink()),
                    actions,
                ]
                .spacing(12)
                .align_x(Alignment::Center)
                .width(Length::Fill),
            )
            .padding(20)
            .width(Length::Fill)
            .style(theme::surface_card),
            container(
                column![
                    row![
                        text("Chat theme").size(15).color(theme::ink()).width(Length::Fill),
                        button(text("Reset to default").size(11))
                            .on_press(Message::ResetChatTheme(cid.to_string()))
                            .style(theme::soft_button)
                            .padding([5, 10]),
                    ]
                    .align_y(Alignment::Center),
                    text("Presets override this conversation only.").size(12).color(theme::muted()),
                    preset_row,
                    corner_row,
                    size_row,
                ]
                .spacing(12),
            )
            .padding(20)
            .width(Length::Fill)
            .style(theme::surface_card),
            container(
                column![
                    text("Chat privacy & timer").size(15).color(theme::ink()),
                    row![
                        text("Disappear").size(12).color(theme::muted()).width(Length::Fixed(74.0)),
                        button(text("Off").size(12))
                            .on_press(Message::SetDisappearTimer(cid.to_string(), 0))
                            .style(if conv.map(|c| c.disappear_seconds).unwrap_or(0) == 0 {
                                theme::primary_button
                            } else {
                                theme::soft_button
                            })
                            .padding([6, 12]),
                        button(text("24h").size(12))
                            .on_press(Message::SetDisappearTimer(cid.to_string(), 86400))
                            .style(if conv.map(|c| c.disappear_seconds).unwrap_or(0) == 86400 {
                                theme::primary_button
                            } else {
                                theme::soft_button
                            })
                            .padding([6, 12]),
                        button(text("7d").size(12))
                            .on_press(Message::SetDisappearTimer(cid.to_string(), 604800))
                            .style(if conv.map(|c| c.disappear_seconds).unwrap_or(0) == 604800 {
                                theme::primary_button
                            } else {
                                theme::soft_button
                            })
                            .padding([6, 12]),
                    ]
                    .spacing(8)
                    .align_y(Alignment::Center),
                    toggler(conv.map(|c| c.my_read_receipts_enabled).unwrap_or(true))
                        .label("Send read receipts in this chat")
                        .on_toggle(move |v| Message::ToggleChatReadReceipts(cid.to_string(), v)),
                    toggler(conv.map(|c| c.my_typing_visible).unwrap_or(true))
                        .label("Show typing indicator in this chat")
                        .on_toggle(move |v| Message::ToggleChatTypingVisible(cid.to_string(), v)),
                ]
                .spacing(12),
            )
            .padding(20)
            .width(Length::Fill)
            .style(theme::surface_card),
        ]
        .spacing(16)
        .padding(24)
        .max_width(720);

        column![
            container(
                row![
                    button(icons::render(Icon::Back, 16.0, theme::ink()))
                        .on_press(Message::Navigate(Route::Thread(cid.to_string())))
                        .style(theme::soft_button)
                        .padding([6, 10]),
                    text("Chat details").size(17).color(theme::ink()),
                ]
                .spacing(10)
                .align_y(Alignment::Center),
            )
            .padding([12, 20])
            .width(Length::Fill)
            .style(theme::header_style),
            scrollable(container(content).width(Length::Fill).center_x(Length::Fill))
                .height(Length::Fill),
        ]
        .height(Length::Fill)
        .into()
    }

    fn view_crew_info(&self, cid: &str) -> Element<'_, Message> {
        let Some(conv) = self.snap.conversations.iter().find(|c| c.id == cid) else {
            return container(text("Crew not found.").color(theme::muted()))
                .padding(24)
                .into();
        };
        let is_owner = conv.role == "owner";
        let mut col = column![container(
            column![
                text_input("Crew name", &self.crew_name)
                    .on_input(Message::CrewName)
                    .style(theme::frost_input)
                    .padding(10),
                text_input("Note", &self.crew_note)
                    .on_input(Message::CrewNote)
                    .style(theme::frost_input)
                    .padding(10),
                button(text(self.t(TextKey::Save)).size(13))
                    .on_press(Message::CrewMetaSave(cid.to_string()))
                    .style(theme::primary_button)
                    .padding([8, 16]),
            ]
            .spacing(8),
        )
        .padding(16)
        .width(Length::Fill)
        .style(theme::surface_card)]
        .spacing(14)
        .padding(22)
        .width(Length::Fixed(640.0));

        let mut mem_col = column![text(format!(
            "{} ({})",
            self.t(TextKey::CrewMembers),
            conv.members.len()
        ))
        .size(15)
        .color(theme::ink())]
        .spacing(8);
        for m in &conv.members {
            let mut r = row![
                self.clickable_avatar(m.id.clone(), &m.handle, 32.0),
                self.clickable_handle(m.id.clone(), &m.handle, 13, theme::ink()),
                text(m.role.as_str())
                    .size(11)
                    .color(theme::muted())
                    .width(Length::Fill),
            ]
            .spacing(8)
            .align_y(Alignment::Center);
            if is_owner && m.id != self.snap.user_id {
                r = r
                    .push(
                        button(text("Make owner").size(11))
                            .on_press(Message::TransferCrewOwner(cid.to_string(), m.id.clone()))
                            .style(theme::soft_button)
                            .padding([4, 9]),
                    )
                    .push(
                        button(text(self.t(TextKey::RemoveAvatar)).size(11))
                            .on_press(Message::RemoveCrewMember(cid.to_string(), m.id.clone()))
                            .style(theme::danger_button)
                            .padding([4, 9]),
                    );
            }
            mem_col = mem_col.push(r);
        }
        col = col.push(container(mem_col).padding(16).style(theme::surface_card));

        let mut add_col = column![text("Add friends").size(15).color(theme::ink())].spacing(8);
        for f in &self.snap.friends {
            if !conv.members.iter().any(|m| m.id == f.id) {
                add_col = add_col.push(
                    row![
                        self.clickable_avatar(f.id.clone(), &f.display_name, 30.0),
                        text(format!("{} (@{})", f.display_name, f.handle))
                            .size(13)
                            .color(theme::ink())
                            .width(Length::Fill),
                        button(text(self.t(TextKey::Add)).size(12))
                            .on_press(Message::AddCrewMember(cid.to_string(), f.clone()))
                            .style(theme::soft_button)
                            .padding([4, 10]),
                    ]
                    .spacing(8)
                    .align_y(Alignment::Center),
                );
            }
        }
        col = col.push(container(add_col).padding(16).style(theme::surface_card));

        let mut inv_col = column![row![
            text("Invite links")
                .size(15)
                .color(theme::ink())
                .width(Length::Fill),
            button(text("New link").size(12))
                .on_press(Message::CreateInvite(cid.to_string()))
                .style(theme::primary_button)
                .padding([6, 12]),
        ]]
        .spacing(8);
        if let Some(link) = &self.latest_invite_link {
            inv_col = inv_col.push(text(link.as_str()).size(11).color(theme::accent()));
        }
        for inv in &self.crew_invites {
            inv_col = inv_col.push(row![
                text(format!("Uses {}/{}", inv.uses, inv.max_uses))
                    .size(12)
                    .color(theme::muted())
                    .width(Length::Fill),
                button(text("Revoke").size(11))
                    .on_press(Message::RevokeInvite(cid.to_string(), inv.id.clone()))
                    .style(theme::danger_button)
                    .padding([4, 8]),
            ]);
        }
        col = col.push(container(inv_col).padding(16).style(theme::surface_card));
        col = col.push(
            button(text("Leave Crew").size(13))
                .on_press(Message::LeaveCrew(cid.to_string()))
                .style(theme::danger_button)
                .padding([9, 16]),
        );

        column![
            container(
                row![
                    button(icons::render(Icon::Back, 16.0, theme::ink()))
                        .on_press(Message::Navigate(Route::Thread(cid.to_string())))
                        .style(theme::soft_button)
                        .padding([6, 10]),
                    text(self.t(TextKey::CrewInfo)).size(19).color(theme::ink()),
                ]
                .spacing(12)
                .align_y(Alignment::Center),
            )
            .padding([12, 20])
            .width(Length::Fill)
            .style(theme::header_style),
            scrollable(container(col).width(Length::Fill).center_x(Length::Fill))
                .height(Length::Fill),
        ]
        .height(Length::Fill)
        .into()
    }

    fn view_plan_form(&self, id: &str, editing: bool) -> Element<'_, Message> {
        let submit = if editing {
            Message::SubmitEditPlan(id.to_string())
        } else {
            Message::SubmitPlan(id.to_string())
        };
        let col = column![
            text_input("Title", &self.plan_title)
                .on_input(Message::PlanTitle)
                .style(theme::frost_input)
                .padding(11),
            row![
                text_input("YYYY-MM-DD", &self.plan_date)
                    .on_input(Message::PlanDate)
                    .style(theme::frost_input)
                    .padding(11),
                text_input("HH:MM", &self.plan_time)
                    .on_input(Message::PlanTime)
                    .style(theme::frost_input)
                    .padding(11),
            ]
            .spacing(10),
            text_input("Location", &self.plan_location)
                .on_input(Message::PlanLocation)
                .style(theme::frost_input)
                .padding(11),
            text_input("Notes", &self.plan_notes)
                .on_input(Message::PlanNotes)
                .style(theme::frost_input)
                .padding(11),
            button(text(self.t(TextKey::Save)).size(14))
                .on_press(submit)
                .style(theme::primary_button)
                .padding([10, 18]),
        ]
        .spacing(12)
        .padding(24)
        .width(Length::Fixed(520.0));
        column![
            container(
                row![
                    button(icons::render(Icon::Back, 16.0, theme::ink()))
                        .on_press(Message::Navigate(Route::Plans))
                        .style(theme::soft_button)
                        .padding([6, 10]),
                    text(if editing { "Edit Plan" } else { self.t(TextKey::NewPlan) })
                        .size(19)
                        .color(theme::ink()),
                ]
                .spacing(12)
                .align_y(Alignment::Center),
            )
            .padding([12, 20])
            .width(Length::Fill)
            .style(theme::header_style),
            container(col).width(Length::Fill).center_x(Length::Fill),
        ]
        .height(Length::Fill)
        .into()
    }

    fn view_friends(&self) -> Element<'_, Message> {
        let mut content = column![row![
            text_input(self.t(TextKey::AddFriendPlaceholder), &self.friend_input)
                .on_input(Message::FriendHandleInput)
                .on_submit(Message::AddFriend)
                .style(theme::frost_input)
                .padding(11)
                .width(Length::Fill),
            button(
                row![
                    icons::render(Icon::UserPlus, 15.0, theme::on_accent()),
                    text(self.t(TextKey::Add)).size(13),
                ]
                .spacing(6)
                .align_y(Alignment::Center),
            )
            .on_press(Message::AddFriend)
            .style(theme::primary_button)
            .padding([10, 18]),
        ]
        .spacing(10)]
        .spacing(14)
        .padding(24)
        .width(Length::Fixed(680.0));

        if !self.snap.incoming.is_empty() {
            content = content.push(text("Incoming requests").size(14).color(theme::muted()));
            for req in &self.snap.incoming {
                content = content.push(
                    container(
                        row![
                            self.clickable_avatar(req.id.clone(), &req.handle, 38.0),
                            self.clickable_handle(req.id.clone(), &req.handle, 14, theme::ink()),
                            Space::new().width(Length::Fill),
                            button(text(self.t(TextKey::Accept)).size(12))
                                .on_press(Message::AcceptRequest(req.request_id.clone()))
                                .style(theme::primary_button)
                                .padding([7, 14]),
                            button(text(self.t(TextKey::Decline)).size(12))
                                .on_press(Message::DeclineRequest(req.request_id.clone()))
                                .style(theme::danger_button)
                                .padding([7, 14]),
                        ]
                        .spacing(10)
                        .align_y(Alignment::Center),
                    )
                    .padding(12)
                    .style(theme::surface_card),
                );
            }
        }
        if !self.snap.outgoing.is_empty() {
            content = content.push(
                text(format!("Sent requests ({})", self.snap.outgoing.len()))
                    .size(14)
                    .color(theme::muted()),
            );
            for req in &self.snap.outgoing {
                content = content.push(
                    container(
                        row![
                            self.clickable_avatar(req.id.clone(), &req.handle, 32.0),
                            text(format!("Pending @{}", req.handle))
                                .size(13)
                                .color(theme::muted()),
                        ]
                        .spacing(10)
                        .align_y(Alignment::Center),
                    )
                    .padding(10)
                    .width(Length::Fill)
                    .style(theme::surface_card),
                );
            }
        }

        content = content.push(
            text(format!(
                "{} ({})",
                self.t(TextKey::YourCircle),
                self.snap.friends.len()
            ))
            .size(14)
            .color(theme::muted()),
        );

        for f in &self.snap.friends {
            let st = self.presence_label(f.online, f.last_seen_at.as_deref());
            content = content.push(
                container(
                    column![
                        row![
                            button(self.avatar_with_dot(&f.id, &f.display_name, 46.0, f.online))
                                .on_press(Message::OpenUserProfile(f.id.clone()))
                                .padding(0)
                                .style(theme::ghost_button),
                            button(
                                column![
                                    text(f.display_name.as_str()).size(15).color(theme::ink()),
                                    text(format!("@{} | {st}", f.handle))
                                        .size(12)
                                        .color(if f.online {
                                            theme::success()
                                        } else {
                                            theme::muted()
                                        }),
                                ]
                                .spacing(2),
                            )
                            .on_press(Message::OpenUserProfile(f.id.clone()))
                            .style(theme::ghost_button)
                            .padding([2, 4])
                            .width(Length::Fill),
                            button(
                                row![
                                    icons::render(Icon::Message, 14.0, theme::on_accent()),
                                    text(self.t(TextKey::Messages)).size(12),
                                ]
                                .spacing(6)
                                .align_y(Alignment::Center),
                            )
                            .on_press(Message::StartDm(f.clone()))
                            .style(theme::primary_button)
                            .padding([7, 14]),
                        ]
                        .spacing(12)
                        .align_y(Alignment::Center),
                        row![
                            button(
                                row![
                                    icons::render(
                                        if f.inner_circle {
                                            Icon::StarFilled
                                        } else {
                                            Icon::Star
                                        },
                                        12.0,
                                        if f.inner_circle {
                                            theme::on_accent()
                                        } else {
                                            theme::ink()
                                        }
                                    ),
                                    text(if f.inner_circle {
                                        self.t(TextKey::InnerCircle)
                                    } else {
                                        self.t(TextKey::Star)
                                    })
                                    .size(11),
                                ]
                                .spacing(5)
                                .align_y(Alignment::Center),
                            )
                            .on_press(Message::ToggleInner(f.id.clone(), !f.inner_circle))
                            .style(if f.inner_circle {
                                theme::primary_button
                            } else {
                                theme::soft_button
                            })
                            .padding([5, 10]),
                            button(text(self.t(TextKey::SafetyNumber)).size(11))
                                .on_press(Message::ShowSafety(f.clone()))
                                .style(theme::soft_button)
                                .padding([5, 10]),
                            button(text(self.t(TextKey::Unfriend)).size(11))
                                .on_press(Message::RemoveFriend(f.id.clone()))
                                .style(theme::soft_button)
                                .padding([5, 10]),
                            button(text(self.t(TextKey::Block)).size(11))
                                .on_press(Message::BlockUser(f.id.clone()))
                                .style(theme::danger_button)
                                .padding([5, 10]),
                        ]
                        .spacing(6),
                    ]
                    .spacing(10),
                )
                .padding(14)
                .width(Length::Fill)
                .style(theme::surface_card),
            );
        }

        column![
            container(text(self.t(TextKey::Friends)).size(19).color(theme::ink()))
                .padding([12, 20])
                .width(Length::Fill)
                .style(theme::header_style),
            scrollable(container(content).width(Length::Fill).center_x(Length::Fill))
                .height(Length::Fill),
        ]
        .height(Length::Fill)
        .into()
    }

    fn view_create(&self) -> Element<'_, Message> {
        let mut form = column![
            row![
                button(text(self.t(TextKey::Moment)).size(13))
                    .on_press(Message::PostKind("moment".to_string()))
                    .style(theme::nav_button(self.post_kind == "moment"))
                    .padding([8, 16]),
                button(text(self.t(TextKey::Ember)).size(13))
                    .on_press(Message::PostKind("ember".to_string()))
                    .style(theme::nav_button(self.post_kind == "ember"))
                    .padding([8, 16]),
            ]
            .spacing(8),
            row![
                button(text(self.t(TextKey::AudienceFriends)).size(12))
                    .on_press(Message::PostAudience("friends".to_string()))
                    .style(theme::nav_button(self.post_audience == "friends"))
                    .padding([6, 12]),
                button(text(self.t(TextKey::AudienceInner)).size(12))
                    .on_press(Message::PostAudience("inner".to_string()))
                    .style(theme::nav_button(self.post_audience == "inner"))
                    .padding([6, 12]),
                button(text(self.t(TextKey::AudienceCrew)).size(12))
                    .on_press(Message::PostAudience("crew".to_string()))
                    .style(theme::nav_button(self.post_audience == "crew"))
                    .padding([6, 12]),
                button(text(self.t(TextKey::AudienceOnlyMe)).size(12))
                    .on_press(Message::PostAudience("only_me".to_string()))
                    .style(theme::nav_button(self.post_audience == "only_me"))
                    .padding([6, 12]),
            ]
            .spacing(8),
        ]
        .spacing(14)
        .padding(24)
        .width(Length::Fixed(580.0));

        if self.post_audience == "crew" {
            let mut crow = row![].spacing(6);
            for c in self.snap.conversations.iter().filter(|c| c.conv_type == "crew") {
                crow = crow.push(
                    button(text(c.title.as_str()).size(12))
                        .on_press(Message::PostCrewId(c.id.clone()))
                        .style(theme::nav_button(
                            self.post_crew_id.as_deref() == Some(c.id.as_str()),
                        ))
                        .padding([6, 10]),
                );
            }
            form = form.push(crow);
        }
        if self.post_kind == "ember" {
            form = form.push(
                row![
                    button(text("1h").size(12))
                        .on_press(Message::PostTtl(1))
                        .style(theme::nav_button(self.post_ttl == 1))
                        .padding([6, 12]),
                    button(text("6h").size(12))
                        .on_press(Message::PostTtl(6))
                        .style(theme::nav_button(self.post_ttl == 6))
                        .padding([6, 12]),
                    button(text("24h").size(12))
                        .on_press(Message::PostTtl(24))
                        .style(theme::nav_button(self.post_ttl == 24))
                        .padding([6, 12]),
                    button(text("72h").size(12))
                        .on_press(Message::PostTtl(72))
                        .style(theme::nav_button(self.post_ttl == 72))
                        .padding([6, 12]),
                ]
                .spacing(8),
            );
        }
        if !self.post_preview_handles.is_empty() {
            let mut prow = row![].spacing(8);
            for h in &self.post_preview_handles {
                prow = prow.push(
                    iced_image(h.clone())
                        .width(Length::Fixed(110.0))
                        .height(Length::Fixed(110.0))
                        .content_fit(iced::ContentFit::Cover)
                        .border_radius(Radius::from(10.0)),
                );
            }
            form = form.push(prow);
        }
        form = form
            .push(
                text_input(self.t(TextKey::CaptionPlaceholder), &self.post_draft)
                    .on_input(Message::PostDraft)
                    .on_submit(Message::SubmitPost)
                    .style(theme::frost_input)
                    .padding(14),
            )
            .push(
                row![
                    button(
                        row![
                            icons::render(Icon::Image, 15.0, theme::ink()),
                            text(format!(
                                "{} ({}/4)",
                                self.t(TextKey::PickPhoto),
                                self.post_photos.len()
                            ))
                            .size(13),
                        ]
                        .spacing(8)
                        .align_y(Alignment::Center),
                    )
                    .on_press(Message::PickPostPhotos)
                    .style(theme::soft_button)
                    .padding([9, 14]),
                    button(text(self.t(TextKey::Clear)).size(13))
                        .on_press(Message::ClearPostPhotos)
                        .style(theme::soft_button)
                        .padding([9, 14]),
                ]
                .spacing(8),
            )
            .push(
                button(
                    text(if self.post_kind == "ember" {
                        self.t(TextKey::ShareEmber)
                    } else {
                        self.t(TextKey::PostMoment)
                    })
                    .size(14),
                )
                .on_press_maybe(
                    (!self.post_draft.trim().is_empty() || !self.post_photos.is_empty())
                        .then_some(Message::SubmitPost),
                )
                .style(theme::primary_button)
                .padding([11, 22]),
            );

        column![
            container(text(self.t(TextKey::Create)).size(19).color(theme::ink()))
                .padding([12, 20])
                .width(Length::Fill)
                .style(theme::header_style),
            scrollable(
                container(container(form).style(theme::surface_card))
                    .padding(24)
                    .width(Length::Fill)
                    .center_x(Length::Fill),
            )
            .height(Length::Fill),
        ]
        .height(Length::Fill)
        .into()
    }

    fn view_plans(&self) -> Element<'_, Message> {
        let mut content = column![].spacing(12).padding(24).width(Length::Fixed(660.0));
        if self.snap.plans.is_empty() {
            content = content.push(
                container(text(self.t(TextKey::NoPlans)).color(theme::muted()))
                    .padding(28)
                    .width(Length::Fill)
                    .center_x(Length::Fill)
                    .style(theme::surface_card),
            );
        }
        for plan in &self.snap.plans {
            content = content.push(
                container(
                    column![
                        row![
                            text(plan.title.as_str())
                                .size(16)
                                .color(theme::ink())
                                .width(Length::Fill),
                            text(format!("{} going, {} maybe", plan.going_count, plan.maybe_count))
                                .size(12)
                                .color(theme::accent()),
                            button(text(self.t(TextKey::Edit)).size(11))
                                .on_press(Message::Navigate(Route::EditPlan(plan.id.clone())))
                                .style(theme::soft_button)
                                .padding([5, 10]),
                        ]
                        .spacing(8)
                        .align_y(Alignment::Center),
                        text(plan.location.as_str()).size(13).color(theme::muted()),
                        text(plan.notes.as_str()).size(13).color(theme::ink()),
                        row![
                            button(text(self.t(TextKey::Going)).size(12))
                                .on_press(Message::RsvpPlan(plan.clone(), "going".to_string()))
                                .style(theme::nav_button(plan.my_rsvp.as_deref() == Some("going")))
                                .padding([6, 12]),
                            button(text(self.t(TextKey::Maybe)).size(12))
                                .on_press(Message::RsvpPlan(plan.clone(), "maybe".to_string()))
                                .style(theme::nav_button(plan.my_rsvp.as_deref() == Some("maybe")))
                                .padding([6, 12]),
                            button(text(self.t(TextKey::Cant)).size(12))
                                .on_press(Message::RsvpPlan(plan.clone(), "cant".to_string()))
                                .style(theme::nav_button(plan.my_rsvp.as_deref() == Some("cant")))
                                .padding([6, 12]),
                            button(text(self.t(TextKey::ExportIcs)).size(12))
                                .on_press(Message::ExportPlanIcs(plan.clone()))
                                .style(theme::soft_button)
                                .padding([6, 12]),
                        ]
                        .spacing(8),
                    ]
                    .spacing(8),
                )
                .width(Length::Fill)
                .padding(16)
                .style(theme::surface_card),
            );
        }
        column![
            container(text(self.t(TextKey::Plans)).size(19).color(theme::ink()))
                .padding([12, 20])
                .width(Length::Fill)
                .style(theme::header_style),
            scrollable(container(content).width(Length::Fill).center_x(Length::Fill))
                .height(Length::Fill),
        ]
        .height(Length::Fill)
        .into()
    }

    fn view_pin_lock(&self) -> Element<'_, Message> {
        let mut card = column![
            text("Enter your PIN").size(22).color(theme::ink()),
            text("Your session stays signed in on this device.").size(13).color(theme::muted()),
            text_input("4 to 6 digits", &self.pin_input)
                .secure(true)
                .on_input(Message::PinInput)
                .on_submit(Message::UnlockPin)
                .style(theme::frost_input)
                .padding(12),
        ]
        .spacing(12);
        if let Some(err) = &self.pin_error {
            card = card.push(text(err.as_str()).size(12).color(theme::danger()));
        }
        card = card
            .push(
                button(text("Unlock").size(14).color(theme::on_accent()))
                    .on_press(Message::UnlockPin)
                    .style(theme::primary_button)
                    .padding([10, 18])
                    .width(Length::Fill),
            )
            .push(
                button(text("Sign in with password instead").size(12).color(theme::muted()))
                    .on_press(Message::SignOut)
                    .style(theme::ghost_button),
            );
        container(
            container(card)
                .padding(28)
                .width(Length::Fixed(360.0))
                .style(theme::surface_card),
        )
        .width(Length::Fill)
        .height(Length::Fill)
        .center_x(Length::Fill)
        .center_y(Length::Fill)
        .into()
    }

    fn view_pin_settings_card(&self) -> Element<'_, Message> {
        let status = if self.pin_enabled {
            "App PIN lock is enabled."
        } else {
            "Add a local 4 to 6 digit PIN so reopening Vesten unlocks quickly without signing in again."
        };
        let mut body = column![
            text("App PIN lock").size(15).color(theme::ink()),
            text(status).size(12).color(theme::muted()),
            row![
                text_input("4 to 6 digits", &self.pin_draft)
                    .secure(true)
                    .on_input(Message::PinDraft)
                    .style(theme::frost_input)
                    .padding(10)
                    .width(Length::Fixed(180.0)),
                button(text(if self.pin_enabled { "Change PIN" } else { "Enable PIN" }).size(13).color(theme::on_accent()))
                    .on_press(Message::SavePin)
                    .style(theme::primary_button)
                    .padding([9, 14]),
            ]
            .spacing(10)
            .align_y(Alignment::Center),
        ]
        .spacing(8);
        if self.pin_enabled {
            body = body.push(
                button(text("Disable PIN").size(12).color(theme::danger()))
                    .on_press(Message::RemovePin)
                    .style(theme::ghost_button),
            );
        }
        container(body)
            .padding(16)
            .width(Length::Fill)
            .style(theme::surface_card)
            .into()
    }

    fn view_settings(&self) -> Element<'_, Message> {
        let s = self.snap.settings.clone();
        let disc = s.as_ref().map(|x| x.discoverable).unwrap_or(true);
        let pres = s.as_ref().map(|x| x.presence_visible).unwrap_or(true);
        let typing = s.as_ref().map(|x| x.typing_enabled).unwrap_or(true);
        let lang_picker = pick_list(
            Language::ALL,
            Some(self.lang),
            Message::SetLanguage,
        )
        .style(theme::frost_pick_list)
        .menu_style(theme::frost_menu)
        .padding([8, 12])
        .width(Length::Fixed(220.0));

        let mut col = column![
            container(
                column![
                    row![
                        icons::render(Icon::Globe, 16.0, theme::accent()),
                        text(self.t(TextKey::LanguageLabel))
                            .size(15)
                            .color(theme::ink()),
                    ]
                    .spacing(8)
                    .align_y(Alignment::Center),
                    text(self.t(TextKey::LanguageHint))
                        .size(12)
                        .color(theme::muted()),
                    lang_picker,
                ]
                .spacing(8),
            )
            .padding(16)
            .width(Length::Fill)
            .style(theme::surface_card),
            theme_studio::view(
                &self.active_theme_id,
                &self.custom_themes,
                &self.studio,
                &self.bubbles,
                Message::ThemeStudio,
            ),
            self.view_pin_settings_card(),
            container(
                column![
                    row![
                        icons::render(Icon::Refresh, 16.0, theme::accent()),
                        text("Sync refresh rate").size(15).color(theme::ink()),
                        if self.is_syncing {
                            text("Syncing...").size(12).color(theme::accent())
                        } else {
                            text("").size(12).color(theme::muted())
                        },
                    ]
                    .spacing(8)
                    .align_y(Alignment::Center),
                    text("Choose how frequently Vesten checks for new messages, receipts, and feed updates.")
                        .size(12)
                        .color(theme::muted()),
                    row![
                        button(text("Fast (2s)").size(12))
                            .on_press(Message::SetRefreshSecs(2))
                            .padding([7, 12])
                            .style(if self.refresh_secs == 2 {
                                theme::primary_button
                            } else {
                                theme::ghost_button
                            }),
                        button(text("Balanced (4s)").size(12))
                            .on_press(Message::SetRefreshSecs(4))
                            .padding([7, 12])
                            .style(if self.refresh_secs == 4 {
                                theme::primary_button
                            } else {
                                theme::ghost_button
                            }),
                        button(text("Saver (10s)").size(12))
                            .on_press(Message::SetRefreshSecs(10))
                            .padding([7, 12])
                            .style(if self.refresh_secs == 10 {
                                theme::primary_button
                            } else {
                                theme::ghost_button
                            }),
                    ]
                    .spacing(8),
                ]
                .spacing(10),
            )
            .padding(16)
            .width(Length::Fill)
            .style(theme::surface_card),
            container(
                column![
                    text("Background notifications")
                        .size(15)
                        .color(theme::ink()),
                    toggler(self.keep_in_background)
                        .label("Keep running in system tray when closed")
                        .on_toggle(Message::ToggleKeepInBackground),
                    toggler(self.autostart_enabled)
                        .label("Launch Vesten on login")
                        .on_toggle(Message::ToggleAutostart),
                    text("When enabled, closing the window keeps Vesten running quietly in the background so message and activity alerts still arrive.")
                        .size(12)
                        .color(theme::muted()),
                ]
                .spacing(10),
            )
            .padding(16)
            .width(Length::Fill)
            .style(theme::surface_card),
            {
                let mut acct_col = column![
                    row![
                        text("Accounts").size(15).color(theme::ink()).width(Length::Fill),
                        button(text("Add account").size(12))
                            .on_press(Message::SignOut)
                            .style(theme::soft_button)
                            .padding([6, 12]),
                    ]
                    .align_y(Alignment::Center),
                ]
                .spacing(8);
                for acc in &self.saved_accounts {
                    let is_current = acc.user_id == self.snap.user_id;
                    let mut r = row![
                        text(format!("@{}", acc.handle))
                            .size(13)
                            .color(if is_current { theme::accent() } else { theme::ink() })
                            .width(Length::Fill),
                    ]
                    .spacing(8)
                    .align_y(Alignment::Center);
                    if is_current {
                        r = r.push(text("Active").size(11).color(theme::muted()));
                    } else {
                        r = r
                            .push(
                                button(text("Switch").size(11))
                                    .on_press(Message::SwitchAccount(acc.handle.clone()))
                                    .style(theme::soft_button)
                                    .padding([4, 10]),
                            )
                            .push(
                                button(text("Remove").size(11))
                                    .on_press(Message::RemoveSavedAccount(acc.user_id.clone()))
                                    .style(theme::ghost_button)
                                    .padding([4, 8]),
                            );
                    }
                    acct_col = acct_col.push(r);
                }
                container(acct_col)
                    .padding(16)
                    .width(Length::Fill)
                    .style(theme::surface_card)
            },
            container(
                column![
                    text(self.t(TextKey::Privacy)).size(15).color(theme::ink()),
                    toggler(disc)
                        .label(self.t(TextKey::Discoverable))
                        .on_toggle(Message::ToggleDiscoverable),
                    toggler(pres)
                        .label(self.t(TextKey::ShowOnlineStatus))
                        .on_toggle(Message::TogglePresence),
                    toggler(typing)
                        .label(self.t(TextKey::TypingIndicators))
                        .on_toggle(Message::ToggleTyping),
                ]
                .spacing(10),
            )
            .padding(16)
            .width(Length::Fill)
            .style(theme::surface_card),
            container(
                column![
                    text(self.t(TextKey::Handle)).size(15).color(theme::ink()),
                    text(
                        self.snap
                            .handle_change_allowed_at
                            .as_deref()
                            .map(|d| format!("Next change allowed after {d}"))
                            .unwrap_or_else(|| "Handle change available now.".to_string()),
                    )
                    .size(11)
                    .color(theme::muted()),
                    row![
                        text_input(self.t(TextKey::Handle), &self.handle_draft)
                            .on_input(Message::HandleDraft)
                            .style(theme::frost_input)
                            .padding(9)
                            .width(Length::Fill),
                        button(text(self.t(TextKey::Save)).size(12))
                            .on_press(Message::SaveHandle)
                            .style(theme::primary_button)
                            .padding([9, 14]),
                    ]
                    .spacing(8),
                ]
                .spacing(8),
            )
            .padding(16)
            .width(Length::Fill)
            .style(theme::surface_card),
            container(
                column![
                    text("Security confirmation").size(15).color(theme::ink()),
                    text(if self.snap.step_up {
                        "Verified for sensitive changes."
                    } else {
                        "Confirm current password to change email, password, codes, export, or delete."
                    })
                    .size(12)
                    .color(theme::muted()),
                    row![
                        text_input("Current password", &self.step_up_pass)
                            .on_input(Message::StepUpPass)
                            .secure(true)
                            .style(theme::frost_input)
                            .padding(9)
                            .width(Length::Fill),
                        button(text("Unlock").size(12))
                            .on_press(Message::SubmitStepUp)
                            .style(theme::primary_button)
                            .padding([9, 14]),
                    ]
                    .spacing(8),
                ]
                .spacing(8),
            )
            .padding(16)
            .width(Length::Fill)
            .style(theme::surface_card),
            container(
                column![
                    text("Password & recovery codes").size(15).color(theme::ink()),
                    text_input("New password (10+ chars)", &self.new_pass_draft)
                        .on_input(Message::NewPassDraft)
                        .secure(true)
                        .style(theme::frost_input)
                        .padding(9),
                    row![
                        button(text("Change password").size(12))
                            .on_press(Message::SubmitChangePass)
                            .style(theme::primary_button)
                            .padding([8, 14]),
                        button(text("New codes").size(12))
                            .on_press(Message::SubmitRegenCodes)
                            .style(theme::soft_button)
                            .padding([8, 14]),
                    ]
                    .spacing(8),
                ]
                .spacing(8),
            )
            .padding(16)
            .width(Length::Fill)
            .style(theme::surface_card),
        ]
        .spacing(12)
        .padding(24)
        .width(Length::Fixed(660.0));

        let mut email_box = column![text("Recovery email").size(15).color(theme::ink())].spacing(8);
        if let Some(em) = &self.security.email {
            if let Some(v) = &em.verified_email {
                email_box = email_box
                    .push(text(format!("Verified: {v}")).size(13).color(theme::ink()))
                    .push(
                        button(text("Remove email").size(12))
                            .on_press(Message::SubmitRemoveEmail)
                            .style(theme::danger_button)
                            .padding([6, 12]),
                    );
            } else {
                if !self.snap.step_up {
                    email_box = email_box.push(
                        text("Confirm your password in Security above before sending a code.")
                            .size(12)
                            .color(theme::muted()),
                    );
                }
                if let Some(p) = &em.pending_email {
                    email_box = email_box
                        .push(text(format!("Pending: {p}")).size(12).color(theme::muted()))
                        .push(
                            row![
                                text_input("6 digit code", &self.email_code_draft)
                                    .on_input(Message::EmailCodeDraft)
                                    .style(theme::frost_input)
                                    .padding(9)
                                    .width(Length::Fill),
                                button(text(if self.email_busy { "Verifying..." } else { "Verify" }).size(12))
                                    .on_press_maybe((!self.email_busy).then_some(Message::SubmitVerifyEmail))
                                    .style(theme::primary_button)
                                    .padding([9, 14]),
                            ]
                            .spacing(8),
                        );
                }
                email_box = email_box.push(
                    row![
                        text_input("Add email", &self.email_draft)
                            .on_input(Message::EmailDraft)
                            .style(theme::frost_input)
                            .padding(9)
                            .width(Length::Fill),
                        button(text(if self.email_busy { "Sending..." } else { self.t(TextKey::Send) }).size(12))
                            .on_press_maybe((!self.email_busy).then_some(Message::SubmitAddEmail))
                            .style(theme::primary_button)
                            .padding([9, 14]),
                    ]
                    .spacing(8),
                );
            }
        }
        if let Some(err) = &self.email_error {
            email_box = email_box.push(text(err.as_str()).size(12).color(theme::danger()));
        }
        if let Some(note) = &self.email_notice {
            email_box = email_box.push(text(note.as_str()).size(12).color(theme::accent()));
        }
        col = col.push(container(email_box).padding(16).width(Length::Fill).style(theme::surface_card));

        let mut sess_box = column![row![
            text(format!("Active sessions ({})", self.security.sessions.len()))
                .size(15)
                .color(theme::ink())
                .width(Length::Fill),
            button(text("Sign out others").size(12))
                .on_press(Message::RevokeOthers)
                .style(theme::soft_button)
                .padding([5, 10]),
        ]]
        .spacing(6);
        for s_item in &self.security.sessions {
            let label = if s_item.current {
                "This device".to_string()
            } else {
                let ua: String = s_item.user_agent.chars().take(36).collect();
                if ua.is_empty() {
                    "Signed-in device".to_string()
                } else {
                    ua
                }
            };
            let mut r = row![text(label).size(12).color(theme::ink()).width(Length::Fill)];
            if !s_item.current {
                r = r.push(
                    button(text("Revoke").size(11))
                        .on_press(Message::RevokeSession(s_item.id.clone()))
                        .style(theme::danger_button)
                        .padding([4, 8]),
                );
            }
            sess_box = sess_box.push(r);
        }
        col = col.push(container(sess_box).padding(16).width(Length::Fill).style(theme::surface_card));

        if !self.security.blocks.is_empty() {
            let mut blk = column![text("Blocked accounts").size(15).color(theme::ink())].spacing(6);
            for b in &self.security.blocks {
                blk = blk.push(row![
                    text(format!("@{}", b.handle))
                        .size(13)
                        .color(theme::ink())
                        .width(Length::Fill),
                    button(text(self.t(TextKey::Unblock)).size(11))
                        .on_press(Message::UnblockUser(b.id.clone()))
                        .style(theme::soft_button)
                        .padding([4, 8]),
                ]);
            }
            col = col.push(container(blk).padding(16).width(Length::Fill).style(theme::surface_card));
        }

        let mut ev_box = column![text("Recent security events").size(15).color(theme::ink())].spacing(4);
        for ev in self.security.events.iter().take(10) {
            ev_box = ev_box.push(text(ev.kind.as_str()).size(12).color(theme::muted()));
        }
        col = col.push(container(ev_box).padding(16).width(Length::Fill).style(theme::surface_card));

        col = col.push(
            container(
                column![
                    text("Data & account").size(15).color(theme::ink()),
                    row![
                        button(text("Export encrypted JSON").size(12))
                            .on_press(Message::ExportData)
                            .style(theme::soft_button)
                            .padding([8, 14]),
                        button(text(self.t(TextKey::CheckUpdates)).size(12))
                            .on_press(Message::CheckUpdate)
                            .style(theme::soft_button)
                            .padding([8, 14]),
                        button(
                            row![
                                icons::render(Icon::LogOut, 14.0, theme::danger()),
                                text(self.t(TextKey::SignOut)).size(12),
                            ]
                            .spacing(6)
                            .align_y(Alignment::Center),
                        )
                        .on_press(Message::SignOut)
                        .style(theme::danger_button)
                        .padding([8, 14]),
                    ]
                    .spacing(8),
                    text_input("Type handle to confirm delete", &self.delete_confirm)
                        .on_input(Message::DeleteConfirmDraft)
                        .style(theme::frost_input)
                        .padding(9),
                    button(text("Delete account permanently").size(12))
                        .on_press(Message::SubmitDeleteAccount)
                        .style(theme::danger_button)
                        .padding([8, 16]),
                ]
                .spacing(10),
            )
            .padding(16)
            .width(Length::Fill)
            .style(theme::surface_card),
        );

        column![
            container(
                row![
                    button(icons::render(Icon::Back, 16.0, theme::ink()))
                        .on_press(Message::Navigate(Route::Profile))
                        .style(theme::soft_button)
                        .padding([6, 10]),
                    text(self.t(TextKey::Settings)).size(19).color(theme::ink()),
                ]
                .spacing(12)
                .align_y(Alignment::Center),
            )
            .padding([12, 20])
            .width(Length::Fill)
            .style(theme::header_style),
            scrollable(container(col).width(Length::Fill).center_x(Length::Fill))
                .height(Length::Fill),
        ]
        .height(Length::Fill)
        .into()
    }

    fn view_activity(&self) -> Element<'_, Message> {
        let mut content = column![].spacing(10).padding(24).width(Length::Fixed(640.0));
        if self.snap.notifications.is_empty() {
            content = content.push(
                container(text(self.t(TextKey::NoActivity)).color(theme::muted()))
                    .padding(28)
                    .width(Length::Fill)
                    .center_x(Length::Fill)
                    .style(theme::surface_card),
            );
        }
        for n in &self.snap.notifications {
            let actor = n.actor_handle.as_deref().unwrap_or("Someone");
            let label = match n.kind.as_str() {
                "friend_request" => format!("@{actor} sent a friend request."),
                "friend_accept" => format!("@{actor} accepted your request."),
                "moment" => format!("@{actor} shared a Moment."),
                "ember" => format!("@{actor} lit an Ember."),
                "comment" => format!("@{actor} replied to your post."),
                "warm" => format!("@{actor} warmed your post."),
                "plan" => "A new Plan was added to a chat.".to_string(),
                _ => "New activity in Vesten.".to_string(),
            };
            let rel = time_util::format_relative_short(&n.created_at);
            let avatar: Element<'_, Message> = if let Some(aid) = &n.actor_id {
                self.clickable_avatar(aid.clone(), actor, 36.0)
            } else {
                container(icons::render(Icon::Bell, 16.0, theme::accent()))
                    .width(Length::Fixed(36.0))
                    .height(Length::Fixed(36.0))
                    .center_x(Length::Fixed(36.0))
                    .center_y(Length::Fixed(36.0))
                    .style(theme::avatar_badge)
                    .into()
            };
            let unread_dot: Element<'_, Message> = if n.read_at.is_none() {
                container(Space::new())
                    .width(Length::Fixed(8.0))
                    .height(Length::Fixed(8.0))
                    .style(theme::pill_badge)
                    .into()
            } else {
                Space::new().width(8).into()
            };
            content = content.push(
                container(
                    row![
                        avatar,
                        column![
                            text(label).size(14).color(theme::ink()),
                            text(rel).size(11).color(theme::muted()),
                        ]
                        .spacing(2)
                        .width(Length::Fill),
                        unread_dot,
                    ]
                    .spacing(12)
                    .align_y(Alignment::Center),
                )
                .width(Length::Fill)
                .padding(12)
                .style(theme::surface_card),
            );
        }
        column![
            container(
                row![
                    text(self.t(TextKey::Activity))
                        .size(19)
                        .color(theme::ink())
                        .width(Length::Fill),
                    button(text(self.t(TextKey::MarkRead)).size(12))
                        .on_press(Message::MarkAllRead)
                        .style(theme::soft_button)
                        .padding([7, 12]),
                ]
                .align_y(Alignment::Center),
            )
            .padding([12, 20])
            .width(Length::Fill)
            .style(theme::header_style),
            scrollable(container(content).width(Length::Fill).center_x(Length::Fill))
                .height(Length::Fill),
        ]
        .height(Length::Fill)
        .into()
    }

    fn view_posts_grid<'a>(&'a self, posts: Vec<&'a MomentVm>, archived: bool) -> Element<'a, Message> {
        if posts.is_empty() {
            return container(
                text(if archived {
                    self.t(TextKey::NoArchived)
                } else {
                    self.t(TextKey::NoMoments)
                })
                .size(13)
                .color(theme::muted()),
            )
            .width(Length::Fill)
            .padding(28)
            .center_x(Length::Fill)
            .style(theme::surface_card)
            .into();
        }
        let mut grid = column![].spacing(12);
        for chunk in posts.chunks(3) {
            let mut r = row![].spacing(12);
            for m in chunk {
                let first_img = m
                    .attachments
                    .first()
                    .and_then(|a| self.media_handles.get(&a.id));
                let tile_body: Element<'_, Message> = if let Some(h) = first_img {
                    iced_image(h.clone())
                        .width(Length::Fill)
                        .height(Length::Fixed(200.0))
                        .content_fit(iced::ContentFit::Cover)
                        .border_radius(Radius::from(10.0))
                        .into()
                } else {
                    let snippet: String = m.text.chars().take(90).collect();
                    container(
                        column![
                            icons::render(
                                if m.kind == "ember" {
                                    Icon::Camera
                                } else {
                                    Icon::Lock
                                },
                                18.0,
                                theme::accent(),
                            ),
                            text(if snippet.is_empty() {
                                "Media post".to_string()
                            } else {
                                snippet
                            })
                            .size(13)
                            .color(theme::ink()),
                        ]
                        .spacing(8)
                        .align_x(Alignment::Center),
                    )
                    .width(Length::Fill)
                    .height(Length::Fixed(200.0))
                    .padding(14)
                    .center_x(Length::Fill)
                    .center_y(Length::Fixed(200.0))
                    .into()
                };

                let tile: Element<'_, Message> = if archived {
                    container(
                        column![
                            tile_body,
                            row![
                                button(text(self.t(TextKey::Restore)).size(11))
                                    .on_press(Message::ArchiveMoment(m.id.clone(), false))
                                    .style(theme::soft_button)
                                    .padding([5, 10]),
                                button(text(self.t(TextKey::Delete)).size(11))
                                    .on_press(Message::DeleteMoment(m.id.clone()))
                                    .style(theme::danger_button)
                                    .padding([5, 10]),
                            ]
                            .spacing(6)
                            .padding(8),
                        ]
                        .spacing(0),
                    )
                    .width(Length::Fill)
                    .style(theme::grid_tile)
                    .into()
                } else {
                    container(tile_body)
                        .width(Length::Fill)
                        .style(theme::grid_tile)
                        .into()
                };
                r = r.push(tile);
            }
            for _ in chunk.len()..3 {
                r = r.push(Space::new().width(Length::Fill));
            }
            grid = grid.push(r);
        }
        grid.into()
    }

    fn view_profile(&self) -> Element<'_, Message> {
        let my_posts: Vec<&MomentVm> = self
            .snap
            .moments
            .iter()
            .filter(|m| m.author_id == self.snap.user_id && m.kind == "moment")
            .collect();
        let archived_refs: Vec<&MomentVm> = self
            .archived_moments
            .iter()
            .filter(|m| m.kind == "moment")
            .collect();
        let my_ember = self
            .snap
            .moments
            .iter()
            .find(|m| m.author_id == self.snap.user_id && m.kind == "ember");
        let my_avatar: Element<'_, Message> = if let Some(ember) = my_ember {
            button(
                container(self.avatar_widget(&self.snap.user_id, &self.snap.display_name, 102.0))
                    .width(Length::Fixed(112.0))
                    .height(Length::Fixed(112.0))
                    .center_x(Length::Fixed(112.0))
                    .center_y(Length::Fixed(112.0))
                    .style(theme::ember_ring_active),
            )
            .on_press(Message::OpenEmberViewer(ember.id.clone()))
            .padding(0)
            .style(theme::ghost_button)
            .into()
        } else {
            self.avatar_widget(&self.snap.user_id, &self.snap.display_name, 108.0)
        };

        let header_card = container(
            row![
                my_avatar,
                Space::new().width(8),
                column![
                    row![
                        text(format!("@{}", self.snap.handle))
                            .size(20)
                            .color(theme::ink()),
                        Space::new().width(10),
                        button(text(self.t(TextKey::Settings)).size(12))
                            .on_press(Message::Navigate(Route::Settings))
                            .style(theme::soft_button)
                            .padding([7, 14]),
                        button(text(self.t(TextKey::SignOut)).size(12))
                            .on_press(Message::SignOut)
                            .style(theme::danger_button)
                            .padding([7, 14]),
                    ]
                    .spacing(8)
                    .align_y(Alignment::Center),
                    row![
                        stat_chip(my_posts.len(), self.t(TextKey::Posts)),
                        stat_chip(self.snap.friends.len(), self.t(TextKey::Friends)),
                        stat_chip(self.snap.plans.len(), self.t(TextKey::Plans)),
                    ]
                    .spacing(22),
                    text(self.snap.display_name.as_str())
                        .size(15)
                        .color(theme::ink()),
                    if self.snap.status.is_empty() {
                        text("").size(1)
                    } else {
                        text(self.snap.status.as_str())
                            .size(12)
                            .color(theme::accent())
                    },
                    if self.snap.bio.is_empty() {
                        text("").size(1)
                    } else {
                        text(self.snap.bio.as_str()).size(13).color(theme::muted())
                    },
                ]
                .spacing(10)
                .width(Length::Fill),
            ]
            .spacing(18)
            .align_y(Alignment::Center),
        )
        .width(Length::Fill)
        .padding(22)
        .style(theme::surface_card);

        let editor = container(
            column![
                text(self.t(TextKey::EditProfile))
                    .size(14)
                    .color(theme::ink()),
                row![
                    button(text(self.t(TextKey::UploadAvatar)).size(12))
                        .on_press(Message::PickAvatar)
                        .style(theme::soft_button)
                        .padding([6, 12]),
                    button(text(self.t(TextKey::RemoveAvatar)).size(12))
                        .on_press(Message::RemoveAvatar)
                        .style(theme::soft_button)
                        .padding([6, 12]),
                ]
                .spacing(8),
                row![
                    text_input(self.t(TextKey::DisplayName), &self.edit_name)
                        .on_input(Message::EditName)
                        .style(theme::frost_input)
                        .padding(9)
                        .width(Length::Fill),
                    text_input("Status", &self.edit_status)
                        .on_input(Message::EditStatus)
                        .style(theme::frost_input)
                        .padding(9)
                        .width(Length::Fill),
                ]
                .spacing(10),
                row![
                    text_input("Bio", &self.edit_bio)
                        .on_input(Message::EditBio)
                        .style(theme::frost_input)
                        .padding(9)
                        .width(Length::Fill),
                    button(text(self.t(TextKey::SaveProfile)).size(12))
                        .on_press(Message::SaveProfile)
                        .style(theme::primary_button)
                        .padding([9, 16]),
                ]
                .spacing(10),
            ]
            .spacing(10),
        )
        .width(Length::Fill)
        .padding(16)
        .style(theme::surface_card);

        let tabs = row![
            button(
                row![
                    icons::render(
                        Icon::Grid,
                        14.0,
                        if self.profile_tab == ProfileTab::Posts {
                            theme::accent()
                        } else {
                            theme::muted()
                        }
                    ),
                    text(self.t(TextKey::Posts)).size(13),
                ]
                .spacing(6)
                .align_y(Alignment::Center),
            )
            .on_press(Message::SetProfileTab(ProfileTab::Posts))
            .style(theme::tab_button(self.profile_tab == ProfileTab::Posts))
            .padding([8, 22]),
            button(
                row![
                    icons::render(
                        Icon::Archive,
                        14.0,
                        if self.profile_tab == ProfileTab::Archived {
                            theme::accent()
                        } else {
                            theme::muted()
                        }
                    ),
                    text(self.t(TextKey::Archived)).size(13),
                ]
                .spacing(6)
                .align_y(Alignment::Center),
            )
            .on_press(Message::SetProfileTab(ProfileTab::Archived))
            .style(theme::tab_button(self.profile_tab == ProfileTab::Archived))
            .padding([8, 22]),
        ]
        .spacing(10);

        let grid = match self.profile_tab {
            ProfileTab::Posts => self.view_posts_grid(my_posts, false),
            ProfileTab::Archived => self.view_posts_grid(archived_refs, true),
        };

        let content = column![header_card, editor, container(tabs).width(Length::Fill).center_x(Length::Fill), grid]
            .spacing(16)
            .padding(24)
            .width(Length::Fixed(780.0));

        column![
            container(text(self.t(TextKey::Profile)).size(19).color(theme::ink()))
                .padding([12, 20])
                .width(Length::Fill)
                .style(theme::header_style),
            scrollable(container(content).width(Length::Fill).center_x(Length::Fill))
                .height(Length::Fill),
        ]
        .height(Length::Fill)
        .into()
    }

    fn view_user_profile<'a>(&'a self, uid: &'a str) -> Element<'a, Message> {
        let friend = self.snap.friends.iter().find(|f| f.id == uid);
        let conv_member = self
            .snap
            .conversations
            .iter()
            .flat_map(|c| c.members.iter())
            .find(|m| m.id == uid);
        let moment_handle = self
            .snap
            .moments
            .iter()
            .find(|m| m.author_id == uid)
            .map(|m| m.author_handle.as_str());
        let handle = friend
            .map(|f| f.handle.as_str())
            .or_else(|| conv_member.map(|m| m.handle.as_str()))
            .or(moment_handle)
            .unwrap_or("member");
        let display_name = friend
            .map(|f| f.display_name.as_str())
            .unwrap_or(handle);
        let online = friend
            .map(|f| f.online)
            .or_else(|| conv_member.map(|m| m.online))
            .unwrap_or(false);
        let last_seen = friend
            .and_then(|f| f.last_seen_at.as_deref())
            .or_else(|| conv_member.and_then(|m| m.last_seen_at.as_deref()));
        let bio = friend.map(|f| f.bio.as_str()).unwrap_or("");
        let status = friend.map(|f| f.status.as_str()).unwrap_or("");
        let presence_txt = self.presence_label(online, last_seen);

        let user_posts: Vec<&MomentVm> = self
            .snap
            .moments
            .iter()
            .filter(|m| m.author_id == uid && m.kind == "moment")
            .collect();

        let mut action_row = row![].spacing(8);
        if let Some(f) = friend {
            action_row = action_row
                .push(
                    button(
                        row![
                            icons::render(Icon::Message, 14.0, theme::on_accent()),
                            text(self.t(TextKey::Messages)).size(12),
                        ]
                        .spacing(6)
                        .align_y(Alignment::Center),
                    )
                    .on_press(Message::StartDm(f.clone()))
                    .style(theme::primary_button)
                    .padding([8, 16]),
                )
                .push(
                    button(
                        text(if f.inner_circle {
                            self.t(TextKey::InnerCircle)
                        } else {
                            self.t(TextKey::Star)
                        })
                        .size(12),
                    )
                    .on_press(Message::ToggleInner(f.id.clone(), !f.inner_circle))
                    .style(if f.inner_circle {
                        theme::primary_button
                    } else {
                        theme::soft_button
                    })
                    .padding([8, 12]),
                )
                .push(
                    button(text(self.t(TextKey::SafetyNumber)).size(12))
                        .on_press(Message::ShowSafety(f.clone()))
                        .style(theme::soft_button)
                        .padding([8, 12]),
                )
                .push(
                    button(text(self.t(TextKey::Unfriend)).size(12))
                        .on_press(Message::RemoveFriend(f.id.clone()))
                        .style(theme::soft_button)
                        .padding([8, 12]),
                );
        }
        action_row = action_row.push(
            button(
                row![
                    icons::render(Icon::Ban, 13.0, theme::danger()),
                    text(self.t(TextKey::Block)).size(12),
                ]
                .spacing(6)
                .align_y(Alignment::Center),
            )
            .on_press(Message::BlockUser(uid.to_string()))
            .style(theme::danger_button)
            .padding([8, 12]),
        );

        let user_ember = self
            .snap
            .moments
            .iter()
            .find(|m| m.author_id == uid && m.kind == "ember");
        let user_avatar: Element<'_, Message> = if let Some(ember) = user_ember {
            button(
                container(self.avatar_with_dot(uid, display_name, 102.0, online))
                    .width(Length::Fixed(112.0))
                    .height(Length::Fixed(112.0))
                    .center_x(Length::Fixed(112.0))
                    .center_y(Length::Fixed(112.0))
                    .style(theme::ember_ring_active),
            )
            .on_press(Message::OpenEmberViewer(ember.id.clone()))
            .padding(0)
            .style(theme::ghost_button)
            .into()
        } else {
            self.avatar_with_dot(uid, display_name, 108.0, online)
        };

        let header_card = container(
            row![
                user_avatar,
                Space::new().width(8),
                column![
                    row![
                        text(format!("@{handle}")).size(20).color(theme::ink()),
                        container(text(presence_txt).size(11).color(if online {
                            theme::success()
                        } else {
                            theme::muted()
                        }))
                        .padding([3, 10])
                        .style(theme::soft_pill),
                    ]
                    .spacing(10)
                    .align_y(Alignment::Center),
                    stat_chip(user_posts.len(), self.t(TextKey::Posts)),
                    text(display_name).size(15).color(theme::ink()),
                    if status.is_empty() {
                        text("").size(1)
                    } else {
                        text(status).size(12).color(theme::accent())
                    },
                    if bio.is_empty() {
                        text("").size(1)
                    } else {
                        text(bio).size(13).color(theme::muted())
                    },
                    action_row,
                ]
                .spacing(10)
                .width(Length::Fill),
            ]
            .spacing(18)
            .align_y(Alignment::Center),
        )
        .width(Length::Fill)
        .padding(22)
        .style(theme::surface_card);

        let grid = self.view_posts_grid(user_posts, false);

        let content = column![header_card, grid]
            .spacing(16)
            .padding(24)
            .width(Length::Fixed(780.0));

        column![
            container(
                row![
                    button(icons::render(Icon::Back, 16.0, theme::ink()))
                        .on_press(Message::CloseUserProfile)
                        .style(theme::soft_button)
                        .padding([6, 10]),
                    text(format!("@{handle}")).size(19).color(theme::ink()),
                ]
                .spacing(12)
                .align_y(Alignment::Center),
            )
            .padding([12, 20])
            .width(Length::Fill)
            .style(theme::header_style),
            scrollable(container(content).width(Length::Fill).center_x(Length::Fill))
                .height(Length::Fill),
        ]
        .height(Length::Fill)
        .into()
    }
}

#[cfg(target_os = "windows")]
fn register_windows_aumid() {
    use std::os::windows::process::CommandExt;
    use std::process::Command;
    let icon_path = std::env::current_exe()
        .ok()
        .and_then(|p| p.parent().map(|d| d.join("vesten.ico")))
        .filter(|p| p.exists())
        .or_else(|| {
            let dir = dirs::data_local_dir()?.join("Vesten");
            std::fs::create_dir_all(&dir).ok()?;
            let path = dir.join("vesten-notif.png");
            std::fs::write(&path, ICON_256_PNG).ok()?;
            Some(path)
        });
    let key = r"HKCU\Software\Classes\AppUserModelId\tech.vesten.desktop";
    let _ = Command::new("reg")
        .args(["add", key, "/v", "DisplayName", "/t", "REG_SZ", "/d", "Vesten", "/f"])
        .creation_flags(0x08000000)
        .status();
    if let Some(path) = icon_path {
        let icon_str = path.to_string_lossy().to_string();
        let _ = Command::new("reg")
            .args(["add", key, "/v", "IconUri", "/t", "REG_SZ", "/d", &icon_str, "/f"])
            .creation_flags(0x08000000)
            .status();
    }
}

#[cfg(not(target_os = "windows"))]
fn register_windows_aumid() {}

fn send_desktop_notification(summary: &str, body: &str) {
    let summary = summary.to_string();
    let body = body.to_string();
    let _ = std::thread::spawn(move || {
        #[cfg(target_os = "windows")]
        {
            let _ = notify_rust::Notification::new()
                .app_id("tech.vesten.desktop")
                .appname("Vesten")
                .summary(&summary)
                .body(&body)
                .show();
        }
        #[cfg(not(target_os = "windows"))]
        {
            let _ = notify_rust::Notification::new()
                .appname("Vesten")
                .summary(&summary)
                .body(&body)
                .show();
        }
    });
}

fn nav_icon_item<'a>(
    icon: Icon,
    label: &'static str,
    active: bool,
    target: Route,
    badge: u32,
) -> Element<'a, Message> {
    let icon_color = if active { theme::accent() } else { theme::muted() };
    let text_color = if active { theme::ink() } else { theme::muted() };
    let mut r = row![
        icons::render(icon, 18.0, icon_color),
        text(label).size(14).color(text_color).width(Length::Fill),
    ]
    .spacing(12)
    .align_y(Alignment::Center);
    if badge > 0 {
        r = r.push(
            container(text(format!("{badge}")).size(11).color(theme::on_accent()))
                .padding([2, 7])
                .style(theme::pill_badge),
        );
    }
    button(r)
        .on_press(Message::Navigate(target))
        .width(Length::Fill)
        .padding([10, 12])
        .style(theme::nav_button(active))
        .into()
}

fn header_icon_badge<'a>(icon: Icon, badge: u32, on_press: Message) -> Element<'a, Message> {
    let inner = button(icons::render(icon, 18.0, theme::ink()))
        .on_press(on_press)
        .style(theme::soft_button)
        .padding([7, 10]);
    if badge == 0 {
        return inner.into();
    }
    stack![
        inner,
        container(
            container(text(format!("{badge}")).size(10).color(theme::on_accent()))
                .padding([1, 5])
                .style(theme::pill_badge),
        )
        .width(Length::Fill)
        .align_x(Alignment::End)
        .align_y(Alignment::Start),
    ]
    .width(Length::Fixed(42.0))
    .height(Length::Fixed(34.0))
    .into()
}

fn stat_chip<'a>(count: usize, label: &'static str) -> Element<'a, Message> {
    row![
        text(format!("{count}")).size(15).color(theme::ink()),
        text(label).size(13).color(theme::muted()),
    ]
    .spacing(5)
    .align_y(Alignment::Center)
    .into()
}

fn initials(name: &str) -> String {
    let cleaned = name.trim().trim_start_matches('@');
    let out: String = cleaned.chars().take(2).collect::<String>().to_uppercase();
    if out.is_empty() {
        "V".to_string()
    } else {
        out
    }
}

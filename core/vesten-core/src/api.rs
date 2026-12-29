use reqwest::{Client, Method, StatusCode};
use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use std::sync::OnceLock;
use std::time::Duration;

use crate::crypto::RecoveryCodeEntry;
use crate::error::{sanitize_http_message, sanitize_network_error, VestenError};
use crate::types::{
    AuthResult, BlockedUser, CrewInviteCreated, CrewInviteItem, CrewInvitePreview, EmailStatus,
    FriendsResponse, HandleAvailability, KeyRecipient, LookupResponse, MeUser, MessagesPage,
    MomentsPage, NotificationItem, QrStartResponse, QrStatusResponse, RawConversation, RawMessage,
    RawPlan, SecurityEventItem, SessionItem, StickerItem, UpdateInfo,
};

pub const DEFAULT_ORIGIN: &str = "https://vesten.tech";
pub const NATIVE_CLIENT_HEADER: &str = "X-Vesten-Client";
pub const NATIVE_CLIENT_VALUE: &str = "native";

#[derive(Debug, Deserialize)]
struct ApiErrorEnvelope {
    error: Option<ApiErrorInner>,
}

#[derive(Debug, Deserialize)]
struct ApiErrorInner {
    code: Option<String>,
    message: Option<String>,
}

fn shared_http_client() -> Result<Client, VestenError> {
    static CLIENT: OnceLock<Client> = OnceLock::new();
    if let Some(existing) = CLIENT.get() {
        return Ok(existing.clone());
    }
    let built = Client::builder()
        .user_agent(format!("Vesten-Native/{}", crate::updater::APP_VERSION))
        .connect_timeout(Duration::from_secs(8))
        .timeout(Duration::from_secs(20))
        .pool_max_idle_per_host(16)
        .tcp_keepalive(Duration::from_secs(30))
        .build()
        .map_err(|e| VestenError::Network(sanitize_network_error(&e)))?;
    Ok(CLIENT.get_or_init(|| built).clone())
}

fn shared_media_client() -> Result<Client, VestenError> {
    static CLIENT: OnceLock<Client> = OnceLock::new();
    if let Some(existing) = CLIENT.get() {
        return Ok(existing.clone());
    }
    let built = Client::builder()
        .user_agent(format!("Vesten-Native/{}", crate::updater::APP_VERSION))
        .connect_timeout(Duration::from_secs(10))
        .timeout(Duration::from_secs(120))
        .pool_max_idle_per_host(8)
        .tcp_keepalive(Duration::from_secs(30))
        .build()
        .map_err(|e| VestenError::Network(sanitize_network_error(&e)))?;
    Ok(CLIENT.get_or_init(|| built).clone())
}

#[derive(Clone)]
pub struct ApiClient {
    origin: String,
    http: Client,
    media_http: Client,
    token: Option<String>,
}

impl ApiClient {
    pub fn new(origin: impl Into<String>) -> Result<Self, VestenError> {
        let origin = origin.into().trim_end_matches('/').to_string();
        let http = shared_http_client()?;
        let media_http = shared_media_client()?;
        Ok(Self {
            origin,
            http,
            media_http,
            token: None,
        })
    }

    pub fn origin(&self) -> &str {
        &self.origin
    }

    pub fn set_token(&mut self, token: Option<String>) {
        self.token = token;
    }

    pub fn token(&self) -> Option<&str> {
        self.token.as_deref()
    }

    fn url(&self, path: &str) -> String {
        format!("{}/api{}", self.origin, path)
    }

    async fn request_json<T: DeserializeOwned>(
        &self,
        method: Method,
        path: &str,
        body: Option<Value>,
    ) -> Result<T, VestenError> {
        let mut req = self
            .http
            .request(method.clone(), self.url(path))
            .header(NATIVE_CLIENT_HEADER, NATIVE_CLIENT_VALUE)
            .header("Origin", "tauri://localhost");
        if let Some(tok) = &self.token {
            req = req.bearer_auth(tok);
        }
        if let Some(json_body) = body {
            req = req.json(&json_body);
        }
        let resp = req
            .send()
            .await
            .map_err(|e| VestenError::Network(sanitize_network_error(&e)))?;
        let status = resp.status();
        let text = resp
            .text()
            .await
            .map_err(|e| VestenError::Network(sanitize_network_error(&e)))?;
        if !status.is_success() {
            let parsed = serde_json::from_str::<ApiErrorEnvelope>(&text).ok();
            let code = parsed
                .as_ref()
                .and_then(|p| p.error.as_ref())
                .and_then(|e| e.code.clone())
                .unwrap_or_else(|| status.as_u16().to_string());
            let raw_message = parsed
                .as_ref()
                .and_then(|p| p.error.as_ref())
                .and_then(|e| e.message.clone());
            let message = sanitize_http_message(status.as_u16(), raw_message);
            return Err(VestenError::Api {
                status: status.as_u16(),
                code,
                message,
            });
        }
        serde_json::from_str(&text)
            .map_err(|_| VestenError::Serialization("Received an unexpected response. Please try again.".to_string()))
    }

    async fn request_ok(
        &self,
        method: Method,
        path: &str,
        body: Option<Value>,
    ) -> Result<(), VestenError> {
        let _: Value = self.request_json(method, path, body).await?;
        Ok(())
    }

    pub async fn prelogin(&self, handle: &str) -> Result<String, VestenError> {
        let encoded = urlencoding_component(handle);
        #[derive(Deserialize)]
        struct Resp {
            salt: String,
        }
        let r: Resp = self
            .request_json(Method::GET, &format!("/auth/prelogin?handle={encoded}"), None)
            .await?;
        Ok(r.salt)
    }

    pub async fn register(
        &self,
        handle: &str,
        auth_key: &str,
        kdf_salt: &str,
        pub_box: &str,
        pub_sign: &str,
        key_backup: &str,
        profile_ct: &str,
        profile_nonce: &str,
        self_wrapped_key: &str,
        recovery_codes: &[RecoveryCodeEntry],
    ) -> Result<AuthResult, VestenError> {
        self.request_json(
            Method::POST,
            "/auth/register",
            Some(json!({
                "handle": handle,
                "authKey": auth_key,
                "kdfSalt": kdf_salt,
                "pubBox": pub_box,
                "pubSign": pub_sign,
                "keyBackup": key_backup,
                "profile": { "ciphertext": profile_ct, "nonce": profile_nonce },
                "selfWrappedKey": self_wrapped_key,
                "recoveryCodes": recovery_codes,
            })),
        )
        .await
    }

    pub async fn login(&self, handle: &str, auth_key: &str) -> Result<AuthResult, VestenError> {
        self.request_json(
            Method::POST,
            "/auth/login",
            Some(json!({ "handle": handle, "authKey": auth_key })),
        )
        .await
    }

    pub async fn logout(&self) -> Result<(), VestenError> {
        self.request_ok(Method::POST, "/auth/logout", Some(json!({})))
            .await
    }

    pub async fn me(&self) -> Result<MeUser, VestenError> {
        #[derive(Deserialize)]
        struct Resp {
            user: MeUser,
        }
        let r: Resp = self.request_json(Method::GET, "/me", None).await?;
        Ok(r.user)
    }

    pub async fn update_profile(&self, ciphertext: &str, nonce: &str) -> Result<(), VestenError> {
        self.request_ok(
            Method::PUT,
            "/me/profile",
            Some(json!({ "ciphertext": ciphertext, "nonce": nonce })),
        )
        .await
    }

    pub async fn update_settings(
        &self,
        discoverable: Option<bool>,
        presence_visible: Option<bool>,
        typing_enabled: Option<bool>,
    ) -> Result<(), VestenError> {
        let mut map = serde_json::Map::new();
        if let Some(v) = discoverable {
            map.insert("discoverable".to_string(), json!(v));
        }
        if let Some(v) = presence_visible {
            map.insert("presenceVisible".to_string(), json!(v));
        }
        if let Some(v) = typing_enabled {
            map.insert("typingEnabled".to_string(), json!(v));
        }
        self.request_ok(Method::PUT, "/me/settings", Some(Value::Object(map)))
            .await
    }

    pub async fn ws_ticket(&self) -> Result<String, VestenError> {
        #[derive(Deserialize)]
        struct Resp {
            ticket: String,
        }
        let r: Resp = self
            .request_json(Method::POST, "/ws/ticket", Some(json!({})))
            .await?;
        Ok(r.ticket)
    }

    pub async fn friends(&self) -> Result<FriendsResponse, VestenError> {
        self.request_json(Method::GET, "/friends", None).await
    }

    pub async fn lookup_user(&self, handle: &str) -> Result<LookupResponse, VestenError> {
        let encoded = urlencoding_component(handle);
        self.request_json(Method::GET, &format!("/users/lookup?handle={encoded}"), None)
            .await
    }

    pub async fn send_friend_request(&self, handle: &str, note: &str) -> Result<String, VestenError> {
        #[derive(Deserialize)]
        struct Resp {
            #[serde(rename = "requestId")]
            request_id: String,
        }
        let r: Resp = self
            .request_json(
                Method::POST,
                "/friends/requests",
                Some(json!({ "handle": handle, "note": note })),
            )
            .await?;
        Ok(r.request_id)
    }

    pub async fn accept_friend_request(&self, request_id: &str) -> Result<(), VestenError> {
        self.request_ok(
            Method::POST,
            &format!("/friends/requests/{request_id}/accept"),
            Some(json!({})),
        )
        .await
    }

    pub async fn decline_friend_request(&self, request_id: &str) -> Result<(), VestenError> {
        self.request_ok(
            Method::POST,
            &format!("/friends/requests/{request_id}/decline"),
            Some(json!({})),
        )
        .await
    }

    pub async fn share_profile_key(&self, friend_id: &str, wrapped_key: &str) -> Result<(), VestenError> {
        self.request_ok(
            Method::PUT,
            &format!("/friends/{friend_id}/profile-key"),
            Some(json!({ "wrappedKey": wrapped_key })),
        )
        .await
    }

    pub async fn conversations(&self) -> Result<Vec<RawConversation>, VestenError> {
        #[derive(Deserialize)]
        struct Resp {
            conversations: Vec<RawConversation>,
        }
        let r: Resp = self.request_json(Method::GET, "/conversations", None).await?;
        Ok(r.conversations)
    }

    pub async fn open_dm(
        &self,
        user_id: &str,
        wrapped_self: &str,
        wrapped_other: &str,
    ) -> Result<String, VestenError> {
        self.open_dm_with_rekey(user_id, wrapped_self, wrapped_other, false)
            .await
    }

    pub async fn open_dm_with_rekey(
        &self,
        user_id: &str,
        wrapped_self: &str,
        wrapped_other: &str,
        force_new: bool,
    ) -> Result<String, VestenError> {
        #[derive(Deserialize)]
        struct Resp {
            id: String,
        }
        let r: Resp = self
            .request_json(
                Method::POST,
                "/conversations/dm",
                Some(json!({
                    "userId": user_id,
                    "wrappedSelf": wrapped_self,
                    "wrappedOther": wrapped_other,
                    "forceNew": force_new,
                })),
            )
            .await?;
        Ok(r.id)
    }

    pub async fn create_crew(
        &self,
        meta_ct: &str,
        meta_nonce: &str,
        members: &[KeyRecipient],
    ) -> Result<String, VestenError> {
        #[derive(Deserialize)]
        struct Resp {
            id: String,
        }
        let r: Resp = self
            .request_json(
                Method::POST,
                "/crews",
                Some(json!({
                    "metaCiphertext": meta_ct,
                    "metaNonce": meta_nonce,
                    "members": members,
                })),
            )
            .await?;
        Ok(r.id)
    }

    pub async fn messages(
        &self,
        conversation_id: &str,
        limit: u32,
        page_token: Option<&str>,
    ) -> Result<MessagesPage, VestenError> {
        let mut path = format!("/conversations/{conversation_id}/messages?limit={limit}");
        if let Some(tok) = page_token {
            path.push_str(&format!("&pageToken={}", urlencoding_component(tok)));
        }
        self.request_json(Method::GET, &path, None).await
    }

    pub async fn send_message(
        &self,
        conversation_id: &str,
        message_id: &str,
        ciphertext: &str,
        nonce: &str,
        reply_to_id: Option<&str>,
    ) -> Result<RawMessage, VestenError> {
        #[derive(Deserialize)]
        struct Resp {
            message: RawMessage,
        }
        let r: Resp = self
            .request_json(
                Method::POST,
                &format!("/conversations/{conversation_id}/messages"),
                Some(json!({
                    "id": message_id,
                    "ciphertext": ciphertext,
                    "nonce": nonce,
                    "replyToId": reply_to_id,
                })),
            )
            .await?;
        Ok(r.message)
    }

    pub async fn mark_read(&self, conversation_id: &str) -> Result<(), VestenError> {
        self.request_ok(
            Method::PUT,
            &format!("/conversations/{conversation_id}/read"),
            Some(json!({})),
        )
        .await
    }

    pub async fn mark_delivered(&self, conversation_id: &str) -> Result<(), VestenError> {
        self.request_ok(
            Method::PUT,
            &format!("/conversations/{conversation_id}/delivered"),
            Some(json!({})),
        )
        .await
    }

    pub async fn send_typing(&self, conversation_id: &str) -> Result<(), VestenError> {
        self.request_ok(
            Method::POST,
            &format!("/conversations/{conversation_id}/typing"),
            Some(json!({})),
        )
        .await
    }

    pub async fn react_message(
        &self,
        message_id: &str,
        ciphertext: &str,
        nonce: &str,
    ) -> Result<(), VestenError> {
        self.request_ok(
            Method::PUT,
            &format!("/messages/{message_id}/reactions"),
            Some(json!({ "ciphertext": ciphertext, "nonce": nonce })),
        )
        .await
    }

    pub async fn delete_message(&self, message_id: &str) -> Result<(), VestenError> {
        self.request_ok(Method::DELETE, &format!("/messages/{message_id}"), None)
            .await
    }

    pub async fn delete_media(&self, media_id: &str) -> Result<(), VestenError> {
        self.request_ok(Method::DELETE, &format!("/media/{media_id}"), None)
            .await
    }

    pub async fn moments(
        &self,
        limit: u32,
        kind: Option<&str>,
        page_token: Option<&str>,
    ) -> Result<MomentsPage, VestenError> {
        let mut path = format!("/moments?limit={limit}");
        if let Some(k) = kind {
            path.push_str(&format!("&kind={}", urlencoding_component(k)));
        }
        if let Some(tok) = page_token {
            path.push_str(&format!("&pageToken={}", urlencoding_component(tok)));
        }
        self.request_json(Method::GET, &path, None).await
    }

    pub async fn create_moment(
        &self,
        id: &str,
        kind: &str,
        ciphertext: &str,
        nonce: &str,
        audience: &str,
        crew_id: Option<&str>,
        ttl_hours: Option<u32>,
        keys: &[KeyRecipient],
        media_ids: &[String],
    ) -> Result<(), VestenError> {
        let mut payload = json!({
            "id": id,
            "kind": kind,
            "ciphertext": ciphertext,
            "nonce": nonce,
            "audience": audience,
            "keys": keys,
            "mediaIds": media_ids,
        });
        if let Some(obj) = payload.as_object_mut() {
            if let Some(cid) = crew_id {
                obj.insert("crewId".to_string(), json!(cid));
            }
            if let Some(ttl) = ttl_hours {
                obj.insert("ttlHours".to_string(), json!(ttl));
            }
        }
        self.request_ok(Method::POST, "/moments", Some(payload)).await
    }

    pub async fn add_moment_comment(
        &self,
        moment_id: &str,
        comment_id: &str,
        ciphertext: &str,
        nonce: &str,
    ) -> Result<(), VestenError> {
        self.request_ok(
            Method::POST,
            &format!("/moments/{moment_id}/comments"),
            Some(json!({ "id": comment_id, "ciphertext": ciphertext, "nonce": nonce })),
        )
        .await
    }

    pub async fn warm_moment(
        &self,
        moment_id: &str,
        ciphertext: &str,
        nonce: &str,
    ) -> Result<(), VestenError> {
        self.request_ok(
            Method::PUT,
            &format!("/moments/{moment_id}/warm"),
            Some(json!({ "ciphertext": ciphertext, "nonce": nonce })),
        )
        .await
    }

    pub async fn unwarm_moment(&self, moment_id: &str) -> Result<(), VestenError> {
        self.request_ok(
            Method::DELETE,
            &format!("/moments/{moment_id}/warm"),
            None,
        )
        .await
    }

    pub async fn plans(&self) -> Result<Vec<RawPlan>, VestenError> {
        #[derive(Deserialize)]
        struct Resp {
            plans: Vec<RawPlan>,
        }
        let r: Resp = self.request_json(Method::GET, "/plans", None).await?;
        Ok(r.plans)
    }

    pub async fn rsvp_plan(&self, plan_id: &str, ciphertext: &str, nonce: &str) -> Result<(), VestenError> {
        self.request_ok(
            Method::PUT,
            &format!("/plans/{plan_id}/rsvp"),
            Some(json!({ "ciphertext": ciphertext, "nonce": nonce })),
        )
        .await
    }

    pub async fn notifications(&self) -> Result<(Vec<NotificationItem>, u32), VestenError> {
        #[derive(Deserialize)]
        struct Resp {
            notifications: Vec<NotificationItem>,
            unread: u32,
        }
        let r: Resp = self.request_json(Method::GET, "/notifications", None).await?;
        Ok((r.notifications, r.unread))
    }

    pub async fn mark_notifications_read(&self) -> Result<(), VestenError> {
        self.request_ok(Method::POST, "/notifications/read", Some(json!({})))
            .await
    }

    pub async fn sessions(&self) -> Result<Vec<SessionItem>, VestenError> {
        #[derive(Deserialize)]
        struct Resp {
            sessions: Vec<SessionItem>,
        }
        let r: Resp = self.request_json(Method::GET, "/auth/sessions", None).await?;
        Ok(r.sessions)
    }

    pub async fn revoke_session(&self, session_id: &str) -> Result<(), VestenError> {
        self.request_ok(Method::DELETE, &format!("/auth/sessions/{session_id}"), None)
            .await
    }

    pub async fn revoke_other_sessions(&self) -> Result<(), VestenError> {
        self.request_ok(Method::DELETE, "/auth/sessions", None).await
    }

    pub async fn security_events(&self) -> Result<Vec<SecurityEventItem>, VestenError> {
        #[derive(Deserialize)]
        struct Resp {
            events: Vec<SecurityEventItem>,
        }
        let r: Resp = self.request_json(Method::GET, "/auth/events", None).await?;
        Ok(r.events)
    }

    pub async fn handle_available(&self, handle: &str) -> Result<HandleAvailability, VestenError> {
        let enc = urlencoding_component(handle);
        self.request_json(Method::GET, &format!("/auth/handle-available?handle={enc}"), None)
            .await
    }

    pub async fn step_up(&self, auth_key: &str) -> Result<(), VestenError> {
        self.request_ok(Method::POST, "/auth/step-up", Some(json!({ "authKey": auth_key })))
            .await
    }

    pub async fn change_password(
        &self,
        auth_key: &str,
        kdf_salt: &str,
        key_backup: &str,
    ) -> Result<(), VestenError> {
        self.request_ok(
            Method::PUT,
            "/auth/password",
            Some(json!({ "authKey": auth_key, "kdfSalt": kdf_salt, "keyBackup": key_backup })),
        )
        .await
    }

    pub async fn regenerate_recovery_codes(&self, codes: &[RecoveryCodeEntry]) -> Result<(), VestenError> {
        self.request_ok(Method::PUT, "/auth/recovery-codes", Some(json!({ "codes": codes })))
            .await
    }

    pub async fn recovery_start(
        &self,
        handle: &str,
        code_hash: &str,
    ) -> Result<RecoveryStartResult, VestenError> {
        self.request_json(
            Method::POST,
            "/auth/recovery/start",
            Some(json!({ "handle": handle, "codeHash": code_hash })),
        )
        .await
    }

    pub async fn recovery_complete(
        &self,
        reset_token: &str,
        auth_key: &str,
        kdf_salt: &str,
        key_backup: &str,
        recovery_codes: &[RecoveryCodeEntry],
    ) -> Result<AuthResult, VestenError> {
        self.request_json(
            Method::POST,
            "/auth/recovery/complete",
            Some(json!({
                "resetToken": reset_token,
                "authKey": auth_key,
                "kdfSalt": kdf_salt,
                "keyBackup": key_backup,
                "recoveryCodes": recovery_codes,
            })),
        )
        .await
    }

    pub async fn change_handle(&self, handle: &str) -> Result<String, VestenError> {
        #[derive(Deserialize)]
        struct Resp {
            handle: String,
        }
        let r: Resp = self
            .request_json(Method::PUT, "/me/handle", Some(json!({ "handle": handle })))
            .await?;
        Ok(r.handle)
    }

    pub async fn set_avatar(&self, media_id: &str) -> Result<(), VestenError> {
        self.request_ok(Method::PUT, "/me/avatar", Some(json!({ "mediaId": media_id })))
            .await
    }

    pub async fn remove_avatar(&self) -> Result<(), VestenError> {
        self.request_ok(Method::DELETE, "/me/avatar", None).await
    }

    pub async fn export_data(&self) -> Result<String, VestenError> {
        let v: Value = self.request_json(Method::GET, "/me/export", None).await?;
        serde_json::to_string_pretty(&v).map_err(|e| VestenError::Serialization(e.to_string()))
    }

    pub async fn delete_account(&self, confirm_handle: &str) -> Result<(), VestenError> {
        self.request_ok(
            Method::DELETE,
            "/me",
            Some(json!({ "confirmHandle": confirm_handle })),
        )
        .await
    }

    pub async fn email_status(&self) -> Result<EmailStatus, VestenError> {
        self.request_json(Method::GET, "/email/me", None).await
    }

    pub async fn add_email(&self, address: &str) -> Result<(), VestenError> {
        self.request_ok(Method::POST, "/email/me", Some(json!({ "address": address })))
            .await
    }

    pub async fn verify_email_code(&self, code: &str) -> Result<(), VestenError> {
        self.request_ok(Method::POST, "/email/me/verify", Some(json!({ "code": code })))
            .await
    }

    pub async fn remove_email(&self) -> Result<(), VestenError> {
        self.request_ok(Method::DELETE, "/email/me", None).await
    }

    pub async fn request_email_reset(&self, address: &str) -> Result<(), VestenError> {
        self.request_ok(
            Method::POST,
            "/email/reset/request",
            Some(json!({ "address": address })),
        )
        .await
    }

    pub async fn remove_friend(&self, friend_id: &str) -> Result<(), VestenError> {
        self.request_ok(Method::DELETE, &format!("/friends/{friend_id}"), None)
            .await
    }

    pub async fn set_inner_circle(&self, friend_id: &str, inner: bool) -> Result<(), VestenError> {
        self.request_ok(
            Method::PUT,
            &format!("/friends/{friend_id}/inner"),
            Some(json!({ "inner": inner })),
        )
        .await
    }

    pub async fn blocks(&self) -> Result<Vec<BlockedUser>, VestenError> {
        #[derive(Deserialize)]
        struct Resp {
            blocks: Vec<BlockedUser>,
        }
        let r: Resp = self.request_json(Method::GET, "/blocks", None).await?;
        Ok(r.blocks)
    }

    pub async fn block_user(&self, user_id: &str) -> Result<(), VestenError> {
        self.request_ok(Method::POST, &format!("/blocks/{user_id}"), Some(json!({})))
            .await
    }

    pub async fn unblock_user(&self, user_id: &str) -> Result<(), VestenError> {
        self.request_ok(Method::DELETE, &format!("/blocks/{user_id}"), None)
            .await
    }

    pub async fn update_crew_meta(
        &self,
        conversation_id: &str,
        meta_ct: &str,
        meta_nonce: &str,
    ) -> Result<(), VestenError> {
        self.request_ok(
            Method::PUT,
            &format!("/crews/{conversation_id}/meta"),
            Some(json!({ "metaCiphertext": meta_ct, "metaNonce": meta_nonce })),
        )
        .await
    }

    pub async fn add_crew_member(
        &self,
        conversation_id: &str,
        user_id: &str,
        wrapped_key: &str,
    ) -> Result<(), VestenError> {
        self.request_ok(
            Method::POST,
            &format!("/crews/{conversation_id}/members"),
            Some(json!({ "userId": user_id, "wrappedKey": wrapped_key })),
        )
        .await
    }

    pub async fn leave_crew(&self, conversation_id: &str) -> Result<(), VestenError> {
        self.request_ok(
            Method::DELETE,
            &format!("/crews/{conversation_id}/members/me"),
            None,
        )
        .await
    }

    pub async fn remove_crew_member(
        &self,
        conversation_id: &str,
        user_id: &str,
    ) -> Result<(), VestenError> {
        self.request_ok(
            Method::DELETE,
            &format!("/crews/{conversation_id}/members/{user_id}"),
            None,
        )
        .await
    }

    pub async fn transfer_crew_owner(
        &self,
        conversation_id: &str,
        user_id: &str,
    ) -> Result<(), VestenError> {
        self.request_ok(
            Method::PUT,
            &format!("/crews/{conversation_id}/members/{user_id}/role"),
            Some(json!({})),
        )
        .await
    }

    pub async fn create_crew_invite(
        &self,
        conversation_id: &str,
        wrapped_key_blob: &str,
        max_uses: u32,
        expires_hours: u32,
    ) -> Result<CrewInviteCreated, VestenError> {
        self.request_json(
            Method::POST,
            &format!("/crews/{conversation_id}/invites"),
            Some(json!({
                "wrappedKeyBlob": wrapped_key_blob,
                "maxUses": max_uses,
                "expiresHours": expires_hours,
            })),
        )
        .await
    }

    pub async fn list_crew_invites(
        &self,
        conversation_id: &str,
    ) -> Result<Vec<CrewInviteItem>, VestenError> {
        #[derive(Deserialize)]
        struct Resp {
            invites: Vec<CrewInviteItem>,
        }
        let r: Resp = self
            .request_json(Method::GET, &format!("/crews/{conversation_id}/invites"), None)
            .await?;
        Ok(r.invites)
    }

    pub async fn revoke_crew_invite(
        &self,
        conversation_id: &str,
        invite_id: &str,
    ) -> Result<(), VestenError> {
        self.request_ok(
            Method::DELETE,
            &format!("/crews/{conversation_id}/invites/{invite_id}"),
            None,
        )
        .await
    }

    pub async fn preview_invite(&self, token: &str) -> Result<CrewInvitePreview, VestenError> {
        #[derive(Deserialize)]
        struct Resp {
            invite: CrewInvitePreview,
        }
        let r: Resp = self
            .request_json(Method::GET, &format!("/invites/{}", urlencoding_component(token)), None)
            .await?;
        Ok(r.invite)
    }

    pub async fn join_invite(&self, token: &str, wrapped_key: &str) -> Result<String, VestenError> {
        #[derive(Deserialize)]
        struct Resp {
            #[serde(rename = "conversationId")]
            conversation_id: String,
        }
        let r: Resp = self
            .request_json(
                Method::POST,
                &format!("/invites/{}/join", urlencoding_component(token)),
                Some(json!({ "wrappedKey": wrapped_key })),
            )
            .await?;
        Ok(r.conversation_id)
    }

    pub async fn edit_message(
        &self,
        message_id: &str,
        ciphertext: &str,
        nonce: &str,
    ) -> Result<RawMessage, VestenError> {
        #[derive(Deserialize)]
        struct Resp {
            message: RawMessage,
        }
        let r: Resp = self
            .request_json(
                Method::PUT,
                &format!("/messages/{message_id}"),
                Some(json!({ "ciphertext": ciphertext, "nonce": nonce })),
            )
            .await?;
        Ok(r.message)
    }

    pub async fn remove_reaction(&self, message_id: &str) -> Result<(), VestenError> {
        self.request_ok(Method::DELETE, &format!("/messages/{message_id}/reactions"), None)
            .await
    }

    pub async fn create_plan(
        &self,
        conversation_id: &str,
        plan_id: &str,
        message_id: &str,
        plan_ct: &str,
        plan_nonce: &str,
        message_ct: &str,
        message_nonce: &str,
    ) -> Result<RawMessage, VestenError> {
        #[derive(Deserialize)]
        struct Resp {
            message: RawMessage,
        }
        let r: Resp = self
            .request_json(
                Method::POST,
                &format!("/conversations/{conversation_id}/plans"),
                Some(json!({
                    "planId": plan_id,
                    "messageId": message_id,
                    "planCiphertext": plan_ct,
                    "planNonce": plan_nonce,
                    "messageCiphertext": message_ct,
                    "messageNonce": message_nonce,
                })),
            )
            .await?;
        Ok(r.message)
    }

    pub async fn update_plan(
        &self,
        plan_id: &str,
        ciphertext: &str,
        nonce: &str,
    ) -> Result<(), VestenError> {
        self.request_ok(
            Method::PUT,
            &format!("/plans/{plan_id}"),
            Some(json!({ "ciphertext": ciphertext, "nonce": nonce })),
        )
        .await
    }

    pub async fn archived_moments(
        &self,
        limit: u32,
        page_token: Option<&str>,
    ) -> Result<MomentsPage, VestenError> {
        let mut path = format!("/moments?limit={limit}&archived=1");
        if let Some(tok) = page_token {
            path.push_str(&format!("&pageToken={}", urlencoding_component(tok)));
        }
        self.request_json(Method::GET, &path, None).await
    }

    pub async fn edit_moment(
        &self,
        moment_id: &str,
        ciphertext: &str,
        nonce: &str,
    ) -> Result<(), VestenError> {
        self.request_ok(
            Method::PUT,
            &format!("/moments/{moment_id}"),
            Some(json!({ "ciphertext": ciphertext, "nonce": nonce })),
        )
        .await
    }

    pub async fn archive_moment(&self, moment_id: &str, archived: bool) -> Result<(), VestenError> {
        self.request_ok(
            Method::PUT,
            &format!("/moments/{moment_id}/archive"),
            Some(json!({ "archived": archived })),
        )
        .await
    }

    pub async fn delete_moment(&self, moment_id: &str) -> Result<(), VestenError> {
        self.request_ok(Method::DELETE, &format!("/moments/{moment_id}"), None)
            .await
    }

    pub async fn delete_comment(
        &self,
        moment_id: &str,
        comment_id: &str,
    ) -> Result<(), VestenError> {
        self.request_ok(
            Method::DELETE,
            &format!("/moments/{moment_id}/comments/{comment_id}"),
            None,
        )
        .await
    }

    pub async fn latest_update(&self) -> Result<UpdateInfo, VestenError> {
        self.request_json(Method::GET, "/updates/latest", None).await
    }

    pub async fn upload_media(
        &self,
        bytes: Vec<u8>,
        conversation_id: Option<&str>,
    ) -> Result<String, VestenError> {
        let mut path = "/media".to_string();
        if let Some(cid) = conversation_id {
            path.push_str(&format!("?conversationId={}", urlencoding_component(cid)));
        }
        let mut req = self
            .media_http
            .post(self.url(&path))
            .header(NATIVE_CLIENT_HEADER, NATIVE_CLIENT_VALUE)
            .header("Origin", "tauri://localhost")
            .header("Content-Type", "application/octet-stream")
            .body(bytes);
        if let Some(tok) = &self.token {
            req = req.bearer_auth(tok);
        }
        let resp = req
            .send()
            .await
            .map_err(|e| VestenError::Network(sanitize_network_error(&e)))?;
        let status = resp.status();
        let text = resp
            .text()
            .await
            .map_err(|e| VestenError::Network(sanitize_network_error(&e)))?;
        if !status.is_success() {
            return Err(VestenError::Api {
                status: status.as_u16(),
                code: "MEDIA_UPLOAD".to_string(),
                message: sanitize_http_message(status.as_u16(), Some("Upload could not be completed. Please try again.".to_string())),
            });
        }
        #[derive(Deserialize)]
        struct Resp {
            id: String,
        }
        let r: Resp = serde_json::from_str(&text)
            .map_err(|_| VestenError::Serialization("Upload response could not be read.".to_string()))?;
        Ok(r.id)
    }

    pub async fn download_media(&self, media_id: &str) -> Result<Vec<u8>, VestenError> {
        let mut req = self
            .media_http
            .get(self.url(&format!("/media/{media_id}")))
            .header(NATIVE_CLIENT_HEADER, NATIVE_CLIENT_VALUE);
        if let Some(tok) = &self.token {
            req = req.bearer_auth(tok);
        }
        let resp = req
            .send()
            .await
            .map_err(|e| VestenError::Network(sanitize_network_error(&e)))?;
        if resp.status() != StatusCode::OK {
            return Err(VestenError::Api {
                status: resp.status().as_u16(),
                code: "MEDIA_DOWNLOAD".to_string(),
                message: "Media could not be loaded.".to_string(),
            });
        }
        resp.bytes()
            .await
            .map(|b| b.to_vec())
            .map_err(|e| VestenError::Network(sanitize_network_error(&e)))
    }

    pub async fn update_conversation_settings(
        &self,
        conversation_id: &str,
        disappear_seconds: u32,
    ) -> Result<(), VestenError> {
        self.request_ok(
            Method::PUT,
            &format!("/conversations/{conversation_id}/settings"),
            Some(json!({ "disappearSeconds": disappear_seconds })),
        )
        .await
    }

    pub async fn pin_message(
        &self,
        conversation_id: &str,
        message_id: Option<&str>,
    ) -> Result<(), VestenError> {
        self.request_ok(
            Method::PUT,
            &format!("/conversations/{conversation_id}/pin"),
            Some(json!({ "messageId": message_id })),
        )
        .await
    }

    pub async fn update_conversation_privacy(
        &self,
        conversation_id: &str,
        read_receipts_enabled: Option<bool>,
        typing_visible: Option<bool>,
        wallpaper_media_id: Option<Option<&str>>,
    ) -> Result<(), VestenError> {
        let mut body = serde_json::Map::new();
        if let Some(v) = read_receipts_enabled {
            body.insert("readReceiptsEnabled".to_string(), json!(v));
        }
        if let Some(v) = typing_visible {
            body.insert("typingVisible".to_string(), json!(v));
        }
        if let Some(v) = wallpaper_media_id {
            body.insert("wallpaperMediaId".to_string(), json!(v));
        }
        self.request_ok(
            Method::PUT,
            &format!("/conversations/{conversation_id}/privacy"),
            Some(Value::Object(body)),
        )
        .await
    }

    pub async fn report_user(
        &self,
        target_user_id: &str,
        reason: &str,
        details: &str,
    ) -> Result<(), VestenError> {
        self.request_ok(
            Method::POST,
            "/reports",
            Some(json!({
                "targetUserId": target_user_id,
                "reason": reason,
                "details": details,
            })),
        )
        .await
    }

    pub async fn list_stickers(&self) -> Result<Vec<StickerItem>, VestenError> {
        #[derive(Deserialize)]
        struct Resp {
            stickers: Vec<StickerItem>,
        }
        let r: Resp = self.request_json(Method::GET, "/stickers", None).await?;
        Ok(r.stickers)
    }

    pub async fn create_sticker(
        &self,
        media_id: &str,
        label: &str,
        pack: &str,
    ) -> Result<StickerItem, VestenError> {
        #[derive(Deserialize)]
        struct Resp {
            sticker: StickerItem,
        }
        let r: Resp = self
            .request_json(
                Method::POST,
                "/stickers",
                Some(json!({ "mediaId": media_id, "label": label, "pack": pack })),
            )
            .await?;
        Ok(r.sticker)
    }

    pub async fn delete_sticker(&self, sticker_id: &str) -> Result<(), VestenError> {
        self.request_ok(Method::DELETE, &format!("/stickers/{sticker_id}"), None)
            .await
    }

    pub async fn qr_start(
        &self,
        pub_box: &str,
        device_label: &str,
    ) -> Result<QrStartResponse, VestenError> {
        self.request_json(
            Method::POST,
            "/auth/qr/start",
            Some(json!({ "pubBox": pub_box, "deviceLabel": device_label })),
        )
        .await
    }

    pub async fn qr_status(&self, poll_token: &str) -> Result<QrStatusResponse, VestenError> {
        let enc = urlencoding_component(poll_token);
        self.request_json(Method::GET, &format!("/auth/qr/status/{enc}"), None)
            .await
    }

    pub async fn send_message_forwarded(
        &self,
        conversation_id: &str,
        id: &str,
        ciphertext: &str,
        nonce: &str,
        forwarded: bool,
    ) -> Result<RawMessage, VestenError> {
        #[derive(Deserialize)]
        struct Resp {
            message: RawMessage,
        }
        let r: Resp = self
            .request_json(
                Method::POST,
                &format!("/conversations/{conversation_id}/messages"),
                Some(json!({
                    "id": id,
                    "ciphertext": ciphertext,
                    "nonce": nonce,
                    "forwarded": forwarded,
                })),
            )
            .await?;
        Ok(r.message)
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RecoveryStartResult {
    #[serde(rename = "resetToken")]
    pub reset_token: String,
    #[serde(rename = "wrappedBackup")]
    pub wrapped_backup: String,
}

fn urlencoding_component(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    for byte in input.bytes() {
        if byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'_' | b'.' | b'~') {
            out.push(byte as char);
        } else {
            out.push('%');
            out.push_str(&format!("{byte:02X}"));
        }
    }
    out
}

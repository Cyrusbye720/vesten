use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs;
use std::path::PathBuf;
use vesten_core::crypto::{derive_master, new_salt, KeyRing};

use crate::theme::ThemeSpec;

const SERVICE: &str = "tech.vesten.desktop";

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct SessionMeta {
    pub user_id: String,
    pub handle: String,
    pub token: String,
    pub key_ring: Option<KeyRing>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct ChatThemePref {
    #[serde(default)]
    pub outgoing: Option<String>,
    #[serde(default)]
    pub incoming: Option<String>,
    #[serde(default)]
    pub bg: Option<String>,
    #[serde(default)]
    pub radius: Option<f32>,
    #[serde(default, rename = "fontSize")]
    pub font_size: Option<u32>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct SavedAccount {
    pub user_id: String,
    pub handle: String,
    pub last_used: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AppPrefs {
    #[serde(default = "default_language")]
    pub language: String,
    #[serde(default = "default_theme_id", rename = "activeThemeId")]
    pub active_theme_id: String,
    #[serde(default, rename = "customThemes")]
    pub custom_themes: Vec<ThemeSpec>,
    #[serde(default, rename = "lastLoginIps")]
    pub last_login_ips: HashMap<String, String>,
    #[serde(default, rename = "lastNotifiedUpdate")]
    pub last_notified_update: Option<String>,
    #[serde(default, rename = "pinSalt")]
    pub pin_salt: Option<String>,
    #[serde(default, rename = "pinVerifier")]
    pub pin_verifier: Option<String>,
    #[serde(default, rename = "pinAttempts")]
    pub pin_attempts: u8,
    #[serde(default = "default_true", rename = "keepInBackground")]
    pub keep_in_background: bool,
    #[serde(default, rename = "outgoingBubble")]
    pub outgoing_bubble: Option<String>,
    #[serde(default, rename = "incomingBubble")]
    pub incoming_bubble: Option<String>,
    #[serde(default = "default_bubble_radius", rename = "bubbleRadius")]
    pub bubble_radius: f32,
    #[serde(default = "default_message_font_size", rename = "messageFontSize")]
    pub message_font_size: u32,
    #[serde(default, rename = "chatThemes")]
    pub chat_themes: HashMap<String, ChatThemePref>,
    #[serde(default, rename = "autostartEnabled")]
    pub autostart_enabled: bool,
    #[serde(default, rename = "savedAccounts")]
    pub saved_accounts: Vec<SavedAccount>,
    #[serde(default = "default_refresh_secs", rename = "refreshSecs")]
    pub refresh_secs: u64,
}

fn default_refresh_secs() -> u64 {
    2
}

fn default_true() -> bool {
    true
}

fn default_bubble_radius() -> f32 {
    16.0
}

fn default_message_font_size() -> u32 {
    14
}

fn default_language() -> String {
    "en".to_string()
}

fn default_theme_id() -> String {
    "rosegold".to_string()
}

impl Default for AppPrefs {
    fn default() -> Self {
        Self {
            language: default_language(),
            active_theme_id: default_theme_id(),
            custom_themes: Vec::new(),
            last_login_ips: HashMap::new(),
            last_notified_update: None,
            pin_salt: None,
            pin_verifier: None,
            pin_attempts: 0,
            keep_in_background: true,
            outgoing_bubble: None,
            incoming_bubble: None,
            bubble_radius: default_bubble_radius(),
            message_font_size: default_message_font_size(),
            chat_themes: HashMap::new(),
            autostart_enabled: false,
            saved_accounts: Vec::new(),
            refresh_secs: default_refresh_secs(),
        }
    }
}

fn config_dir() -> Option<PathBuf> {
    dirs::config_dir().map(|d| d.join("Vesten"))
}

fn meta_path() -> Option<PathBuf> {
    config_dir().map(|d| d.join("session.json"))
}

fn prefs_path() -> Option<PathBuf> {
    config_dir().map(|d| d.join("prefs.json"))
}

pub fn load_prefs() -> AppPrefs {
    let Some(path) = prefs_path() else {
        return AppPrefs::default();
    };
    fs::read_to_string(path)
        .ok()
        .and_then(|raw| serde_json::from_str::<AppPrefs>(&raw).ok())
        .unwrap_or_default()
}

pub fn save_prefs(prefs: &AppPrefs) -> Result<(), String> {
    let Some(path) = prefs_path() else {
        return Ok(());
    };
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let raw = serde_json::to_string_pretty(prefs).map_err(|e| e.to_string())?;
    fs::write(path, raw).map_err(|e| e.to_string())
}

pub fn get_last_login_ip(handle: &str) -> Option<String> {
    let key = handle.trim().trim_start_matches('@').to_ascii_lowercase();
    if key.is_empty() {
        return None;
    }
    load_prefs()
        .last_login_ips
        .get(&key)
        .cloned()
        .filter(|s| !s.trim().is_empty())
}

pub fn set_last_login_ip(handle: &str, ip: &str) {
    let key = handle.trim().trim_start_matches('@').to_ascii_lowercase();
    let trimmed = ip.trim();
    if key.is_empty() || trimmed.is_empty() {
        return;
    }
    let mut prefs = load_prefs();
    prefs.last_login_ips.insert(key, trimmed.to_string());
    let _ = save_prefs(&prefs);
}

pub fn has_pin() -> bool {
    let p = load_prefs();
    p.pin_salt.as_deref().is_some_and(|s| !s.is_empty())
        && p.pin_verifier.as_deref().is_some_and(|s| !s.is_empty())
}

pub fn set_pin(pin: &str) -> Result<(), String> {
    let clean = pin.trim();
    if !(4..=6).contains(&clean.len()) || !clean.chars().all(|c| c.is_ascii_digit()) {
        return Err("Enter a 4 to 6 digit PIN.".to_string());
    }
    let salt = new_salt();
    let keys = derive_master(clean, &salt).map_err(|_| "Could not set PIN.".to_string())?;
    let mut prefs = load_prefs();
    prefs.pin_salt = Some(salt);
    prefs.pin_verifier = Some(keys.auth_key);
    prefs.pin_attempts = 0;
    save_prefs(&prefs)
}

pub fn clear_pin() {
    let mut prefs = load_prefs();
    prefs.pin_salt = None;
    prefs.pin_verifier = None;
    prefs.pin_attempts = 0;
    let _ = save_prefs(&prefs);
}

pub fn verify_pin(pin: &str) -> Result<bool, u8> {
    let mut prefs = load_prefs();
    let (Some(salt), Some(expected)) = (prefs.pin_salt.clone(), prefs.pin_verifier.clone()) else {
        return Ok(true);
    };
    let clean = pin.trim();
    let matched = derive_master(clean, &salt)
        .map(|k| k.auth_key == expected)
        .unwrap_or(false);
    if matched {
        prefs.pin_attempts = 0;
        let _ = save_prefs(&prefs);
        Ok(true)
    } else {
        prefs.pin_attempts = prefs.pin_attempts.saturating_add(1);
        let attempts = prefs.pin_attempts;
        if attempts >= 5 {
            prefs.pin_salt = None;
            prefs.pin_verifier = None;
            prefs.pin_attempts = 0;
            let _ = save_prefs(&prefs);
            Err(attempts)
        } else {
            let _ = save_prefs(&prefs);
            Ok(false)
        }
    }
}

pub fn should_notify_update(version: &str) -> bool {
    let mut prefs = load_prefs();
    if prefs.last_notified_update.as_deref() == Some(version) {
        return false;
    }
    prefs.last_notified_update = Some(version.to_string());
    let _ = save_prefs(&prefs);
    true
}

pub fn save_session(meta: &SessionMeta) -> Result<(), String> {
    if let Ok(entry) = keyring::Entry::new(SERVICE, "token") {
        let _ = entry.set_password(&meta.token);
    }
    if let Some(ring) = &meta.key_ring {
        if let Ok(entry) = keyring::Entry::new(SERVICE, "keyring") {
            if let Ok(raw) = serde_json::to_string(ring) {
                let _ = entry.set_password(&raw);
            }
        }
    }
    if let Some(path) = meta_path() {
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent).map_err(|e| e.to_string())?;
        }
        let minimal = serde_json::json!({
            "user_id": meta.user_id,
            "handle": meta.handle,
        });
        fs::write(&path, minimal.to_string()).map_err(|e| e.to_string())?;
    }
    Ok(())
}

pub fn load_session() -> Option<SessionMeta> {
    let path = meta_path()?;
    let raw = fs::read_to_string(path).ok()?;
    let val: serde_json::Value = serde_json::from_str(&raw).ok()?;
    let user_id = val.get("user_id")?.as_str()?.to_string();
    let handle = val.get("handle")?.as_str()?.to_string();
    let token = keyring::Entry::new(SERVICE, "token").ok()?.get_password().ok()?;
    let ring_raw = keyring::Entry::new(SERVICE, "keyring").ok()?.get_password().ok()?;
    let key_ring: KeyRing = serde_json::from_str(&ring_raw).ok()?;
    Some(SessionMeta {
        user_id,
        handle,
        token,
        key_ring: Some(key_ring),
    })
}

pub fn clear_session() {
    if let Ok(entry) = keyring::Entry::new(SERVICE, "token") {
        let _ = entry.delete_credential();
    }
    if let Ok(entry) = keyring::Entry::new(SERVICE, "keyring") {
        let _ = entry.delete_credential();
    }
    if let Some(path) = meta_path() {
        let _ = fs::remove_file(path);
    }
}

pub fn save_account_slot(user_id: &str, handle: &str) {
    let mut prefs = load_prefs();
    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    prefs.saved_accounts.retain(|a| a.user_id != user_id && a.handle != handle);
    prefs.saved_accounts.insert(
        0,
        SavedAccount {
            user_id: user_id.to_string(),
            handle: handle.to_string(),
            last_used: now,
        },
    );
    prefs.saved_accounts.truncate(6);
    let _ = save_prefs(&prefs);
}

pub fn remove_account_slot(user_id_or_handle: &str) {
    let mut prefs = load_prefs();
    prefs
        .saved_accounts
        .retain(|a| a.user_id != user_id_or_handle && a.handle != user_id_or_handle);
    let _ = save_prefs(&prefs);
}

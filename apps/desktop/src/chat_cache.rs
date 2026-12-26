use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs;
use std::path::PathBuf;

use crate::models::{ConversationVm, MessageVm};

const MAX_MESSAGES_PER_THREAD: usize = 120;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct OutboxItem {
    pub id: String,
    pub conversation_id: String,
    pub text: String,
    #[serde(default)]
    pub reply_to_id: Option<String>,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct ChatCacheData {
    #[serde(default)]
    pub conversations: Vec<ConversationVm>,
    #[serde(default)]
    pub messages: HashMap<String, Vec<MessageVm>>,
    #[serde(default)]
    pub outbox: Vec<OutboxItem>,
}

fn cache_dir() -> Option<PathBuf> {
    dirs::data_local_dir().or_else(dirs::config_dir).map(|d| d.join("Vesten").join("cache"))
}

fn sanitize_user_id(user_id: &str) -> String {
    user_id
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_')
        .collect()
}

fn cache_file(user_id: &str) -> Option<PathBuf> {
    let clean = sanitize_user_id(user_id);
    if clean.is_empty() {
        return None;
    }
    cache_dir().map(|d| d.join(format!("chats-{clean}.json")))
}

pub fn load_chat_cache(user_id: &str) -> ChatCacheData {
    let Some(path) = cache_file(user_id) else {
        return ChatCacheData::default();
    };
    fs::read_to_string(path)
        .ok()
        .and_then(|raw| serde_json::from_str::<ChatCacheData>(&raw).ok())
        .unwrap_or_default()
}

pub fn save_chat_cache(user_id: &str, data: &ChatCacheData) {
    let Some(path) = cache_file(user_id) else {
        return;
    };
    if let Some(parent) = path.parent() {
        if fs::create_dir_all(parent).is_err() {
            return;
        }
    }
    let mut trimmed = data.clone();
    for msgs in trimmed.messages.values_mut() {
        if msgs.len() > MAX_MESSAGES_PER_THREAD {
            let start = msgs.len() - MAX_MESSAGES_PER_THREAD;
            *msgs = msgs.split_off(start);
        }
    }
    if let Ok(raw) = serde_json::to_string(&trimmed) {
        let _ = fs::write(path, raw);
    }
}

pub fn clear_chat_cache(user_id: &str) {
    if let Some(path) = cache_file(user_id) {
        let _ = fs::remove_file(path);
    }
}

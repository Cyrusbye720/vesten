use serde_json::{json, Value};

use crate::crypto::{decrypt_with_key, encrypt_with_key, CipherEnvelope};
use crate::error::VestenError;
use crate::types::{DecryptedChatPayload, DecryptedCrewMeta, DecryptedMomentContent, DecryptedPlan};

pub fn encrypt_text_message(conv_key: &str, text: &str) -> Result<CipherEnvelope, VestenError> {
    let payload = json!({ "kind": "text", "text": text }).to_string();
    encrypt_with_key(conv_key, &payload)
}

pub fn encrypt_media_message(
    conv_key: &str,
    text: &str,
    media_id: &str,
    media_name: &str,
    media_mime: &str,
    media_kind: &str,
    media_size: u64,
) -> Result<CipherEnvelope, VestenError> {
    let payload = json!({
        "kind": "media",
        "text": text,
        "media": {
            "id": media_id,
            "name": media_name,
            "mime": media_mime,
            "kind": media_kind,
            "size": media_size,
        }
    })
    .to_string();
    encrypt_with_key(conv_key, &payload)
}

pub fn encrypt_reaction(conv_key: &str, emoji: &str) -> Result<CipherEnvelope, VestenError> {
    let payload = json!({ "emoji": emoji }).to_string();
    encrypt_with_key(conv_key, &payload)
}

pub fn decrypt_reaction(conv_key: &str, envelope: &CipherEnvelope) -> Result<String, VestenError> {
    let json_text = decrypt_with_key(conv_key, envelope)?;
    let v: Value = serde_json::from_str(&json_text)
        .map_err(|_| VestenError::Crypto("Invalid reaction content".to_string()))?;
    Ok(v.get("emoji").and_then(|x| x.as_str()).unwrap_or("").to_string())
}

pub fn decrypt_chat_payload(conv_key: &str, envelope: &CipherEnvelope) -> Result<DecryptedChatPayload, VestenError> {
    let json_text = decrypt_with_key(conv_key, envelope)?;
    let v: Value = serde_json::from_str(&json_text)
        .map_err(|_| VestenError::Crypto("Invalid message payload".to_string()))?;
    let kind = v.get("kind").and_then(|x| x.as_str()).unwrap_or("text").to_string();
    let text = v.get("text").and_then(|x| x.as_str()).unwrap_or("").to_string();
    let media = v.get("media");
    Ok(DecryptedChatPayload {
        kind,
        text,
        media_id: media.and_then(|m| m.get("id")).and_then(|x| x.as_str()).map(String::from),
        media_name: media.and_then(|m| m.get("name")).and_then(|x| x.as_str()).map(String::from),
        media_mime: media.and_then(|m| m.get("mime")).and_then(|x| x.as_str()).map(String::from),
        media_kind: media.and_then(|m| m.get("kind")).and_then(|x| x.as_str()).map(String::from),
        media_size: media.and_then(|m| m.get("size")).and_then(|x| x.as_u64()),
    })
}

pub fn encrypt_crew_meta(conv_key: &str, meta: &DecryptedCrewMeta) -> Result<CipherEnvelope, VestenError> {
    let payload = serde_json::to_string(meta)
        .map_err(|_| VestenError::Serialization("Crew metadata invalid".to_string()))?;
    encrypt_with_key(conv_key, &payload)
}

pub fn decrypt_crew_meta(conv_key: &str, envelope: &CipherEnvelope) -> Result<DecryptedCrewMeta, VestenError> {
    let json_text = decrypt_with_key(conv_key, envelope)?;
    serde_json::from_str(&json_text)
        .map_err(|_| VestenError::Crypto("Invalid crew metadata".to_string()))
}

pub fn decrypt_moment_content(moment_key: &str, envelope: &CipherEnvelope) -> Result<DecryptedMomentContent, VestenError> {
    let json_text = decrypt_with_key(moment_key, envelope)?;
    serde_json::from_str(&json_text)
        .map_err(|_| VestenError::Crypto("Invalid moment content".to_string()))
}

pub fn encrypt_moment_content(moment_key: &str, content: &DecryptedMomentContent) -> Result<CipherEnvelope, VestenError> {
    let payload = serde_json::to_string(content)
        .map_err(|_| VestenError::Serialization("Moment content invalid".to_string()))?;
    encrypt_with_key(moment_key, &payload)
}

pub fn encrypt_plan(conv_key: &str, plan: &DecryptedPlan) -> Result<CipherEnvelope, VestenError> {
    let payload = serde_json::to_string(plan)
        .map_err(|_| VestenError::Serialization("Plan content invalid".to_string()))?;
    encrypt_with_key(conv_key, &payload)
}

pub fn decrypt_plan(conv_key: &str, envelope: &CipherEnvelope) -> Result<DecryptedPlan, VestenError> {
    let json_text = decrypt_with_key(conv_key, envelope)?;
    serde_json::from_str(&json_text)
        .map_err(|_| VestenError::Crypto("Invalid plan content".to_string()))
}

pub fn encrypt_rsvp(conv_key: &str, status: &str) -> Result<CipherEnvelope, VestenError> {
    let payload = json!({ "status": status }).to_string();
    encrypt_with_key(conv_key, &payload)
}

pub fn decrypt_rsvp(conv_key: &str, envelope: &CipherEnvelope) -> Result<String, VestenError> {
    let json_text = decrypt_with_key(conv_key, envelope)?;
    let v: Value = serde_json::from_str(&json_text)
        .map_err(|_| VestenError::Crypto("Invalid RSVP content".to_string()))?;
    Ok(v.get("status").and_then(|x| x.as_str()).unwrap_or("maybe").to_string())
}

pub fn decrypt_comment_text(moment_key: &str, envelope: &CipherEnvelope) -> Result<String, VestenError> {
    let json_text = decrypt_with_key(moment_key, envelope)?;
    let v: Value = serde_json::from_str(&json_text)
        .map_err(|_| VestenError::Crypto("Invalid comment content".to_string()))?;
    Ok(v.get("text").and_then(|x| x.as_str()).unwrap_or("").to_string())
}

pub fn encrypt_comment_text(moment_key: &str, text: &str) -> Result<CipherEnvelope, VestenError> {
    let payload = json!({ "text": text }).to_string();
    encrypt_with_key(moment_key, &payload)
}

pub fn encrypt_warm_emoji(moment_key: &str, emoji: &str) -> Result<CipherEnvelope, VestenError> {
    let payload = json!({ "emoji": emoji }).to_string();
    encrypt_with_key(moment_key, &payload)
}

pub fn decrypt_warm_emoji(moment_key: &str, envelope: &CipherEnvelope) -> Result<String, VestenError> {
    let json_text = decrypt_with_key(moment_key, envelope)?;
    let v: Value = serde_json::from_str(&json_text)
        .map_err(|_| VestenError::Crypto("Invalid warm content".to_string()))?;
    Ok(v.get("emoji").and_then(|x| x.as_str()).unwrap_or("♥").to_string())
}

fn escape_ics(value: &str) -> String {
    value
        .replace('\\', "\\\\")
        .replace("\r\n", "\\n")
        .replace('\n', "\\n")
        .replace(',', "\\,")
        .replace(';', "\\;")
}

fn fold_ics_line(line: &str) -> String {
    let chars: Vec<char> = line.chars().collect();
    if chars.len() <= 73 {
        return line.to_string();
    }
    let mut parts = Vec::new();
    let mut index = 0usize;
    while index < chars.len() {
        let size = if index == 0 { 73 } else { 72 };
        let end = (index + size).min(chars.len());
        let slice: String = chars[index..end].iter().collect();
        if index == 0 {
            parts.push(slice);
        } else {
            parts.push(format!(" {slice}"));
        }
        index = end;
    }
    parts.join("\r\n")
}

fn compact_ics_stamp(iso: &str) -> String {
    let trimmed = iso.trim();
    let mut out = String::new();
    for ch in trimmed.chars() {
        if ch == '.' {
            break;
        }
        if ch.is_ascii_alphanumeric() {
            out.push(ch);
        }
    }
    if out.len() >= 15 && !out.ends_with('Z') {
        out.push('Z');
    }
    out
}

pub fn build_plan_ics(
    id: &str,
    title: &str,
    starts_at_iso: &str,
    location: &str,
    notes: &str,
    conversation_title: &str,
) -> String {
    let stamp = compact_ics_stamp(starts_at_iso);
    let summary = if title.trim().is_empty() { "Plan on Vesten" } else { title.trim() };
    let desc = if notes.trim().is_empty() {
        format!("Planned in {} on Vesten.", conversation_title)
    } else {
        format!("{}\n\nPlanned in {} on Vesten.", notes.trim(), conversation_title)
    };
    let mut lines = vec![
        "BEGIN:VCALENDAR".to_string(),
        "VERSION:2.0".to_string(),
        "PRODID:-//Vesten//Plans//EN".to_string(),
        "CALSCALE:GREGORIAN".to_string(),
        "METHOD:PUBLISH".to_string(),
        "BEGIN:VEVENT".to_string(),
        format!("UID:{id}@vesten.tech"),
        format!("DTSTAMP:{stamp}"),
        format!("DTSTART:{stamp}"),
        format!("SUMMARY:{}", escape_ics(summary)),
    ];
    if !location.trim().is_empty() {
        lines.push(format!("LOCATION:{}", escape_ics(location.trim())));
    }
    lines.push(format!("DESCRIPTION:{}", escape_ics(&desc)));
    lines.push("END:VEVENT".to_string());
    lines.push("END:VCALENDAR".to_string());
    format!("{}\r\n", lines.iter().map(|l| fold_ics_line(l)).collect::<Vec<_>>().join("\r\n"))
}

pub fn validate_handle(handle: &str) -> Option<String> {
    let normalized = handle.trim().trim_start_matches('@').to_ascii_lowercase();
    if normalized.len() < 3 || normalized.len() > 20 {
        return Some("Handle must be 3 to 20 characters.".to_string());
    }
    let bytes = normalized.as_bytes();
    if !bytes[0].is_ascii_alphanumeric() {
        return Some("Handle must start with a letter or number.".to_string());
    }
    if !normalized
        .chars()
        .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '_')
    {
        return Some("Use lowercase letters, numbers, or underscores.".to_string());
    }
    None
}

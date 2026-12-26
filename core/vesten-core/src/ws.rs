use futures_util::{SinkExt, StreamExt};
use serde::{Deserialize, Serialize};
use tokio::sync::mpsc;
use tokio_tungstenite::connect_async;
use tokio_tungstenite::tungstenite::Message;

use crate::api::ApiClient;
use crate::error::VestenError;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RealtimeEvent {
    #[serde(rename = "type")]
    pub kind: String,
    #[serde(rename = "conversationId")]
    pub conversation_id: Option<String>,
    #[serde(rename = "momentId")]
    pub moment_id: Option<String>,
    #[serde(rename = "userId")]
    pub user_id: Option<String>,
    pub online: Option<bool>,
    #[serde(rename = "readAt", default)]
    pub read_at: Option<String>,
    #[serde(rename = "deliveredAt", default)]
    pub delivered_at: Option<String>,
}

pub fn build_ws_url(origin: &str, ticket: &str) -> String {
    let trimmed = origin.trim_end_matches('/');
    let ws_origin = if let Some(rest) = trimmed.strip_prefix("https://") {
        format!("wss://{rest}")
    } else if let Some(rest) = trimmed.strip_prefix("http://") {
        format!("ws://{rest}")
    } else {
        format!("wss://{trimmed}")
    };
    format!("{ws_origin}/ws?ticket={ticket}")
}

pub async fn run_ws_session(
    api: &ApiClient,
    tx: mpsc::UnboundedSender<RealtimeEvent>,
) -> Result<(), VestenError> {
    let ticket = api.ws_ticket().await?;
    let url = build_ws_url(api.origin(), &ticket);
    let (stream, _) = connect_async(&url)
        .await
        .map_err(|e| VestenError::Network(e.to_string()))?;
    let (mut write, mut read) = stream.split();
    let ping = tokio::spawn(async move {
        let mut interval = tokio::time::interval(std::time::Duration::from_secs(15));
        loop {
            interval.tick().await;
            if write
                .send(Message::Text("{\"type\":\"ping\"}".into()))
                .await
                .is_err()
            {
                break;
            }
        }
    });
    while let Some(item) = read.next().await {
        match item {
            Ok(Message::Text(text)) => {
                if let Ok(event) = serde_json::from_str::<RealtimeEvent>(&text) {
                    if event.kind != "pong" {
                        let _ = tx.send(event);
                    }
                }
            }
            Ok(Message::Close(_)) | Err(_) => break,
            _ => {}
        }
    }
    ping.abort();
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn realtime_event_deserializes_conversation_read() {
        let raw = r#"{
            "type": "conversation:read",
            "conversationId": "c1",
            "userId": "u1",
            "readAt": "2026-12-25T08:00:00.000Z"
        }"#;
        let event: RealtimeEvent = serde_json::from_str(raw).unwrap();
        assert_eq!(event.kind, "conversation:read");
        assert_eq!(event.conversation_id.as_deref(), Some("c1"));
        assert_eq!(event.user_id.as_deref(), Some("u1"));
        assert_eq!(event.read_at.as_deref(), Some("2026-12-25T08:00:00.000Z"));
    }

    #[test]
    fn realtime_event_deserializes_conversation_delivered() {
        let raw = r#"{
            "type": "conversation:delivered",
            "conversationId": "c2",
            "userId": "u2",
            "deliveredAt": "2026-12-25T08:05:00.000Z"
        }"#;
        let event: RealtimeEvent = serde_json::from_str(raw).unwrap();
        assert_eq!(event.kind, "conversation:delivered");
        assert_eq!(event.conversation_id.as_deref(), Some("c2"));
        assert_eq!(event.user_id.as_deref(), Some("u2"));
        assert_eq!(
            event.delivered_at.as_deref(),
            Some("2026-12-25T08:05:00.000Z")
        );
    }
}

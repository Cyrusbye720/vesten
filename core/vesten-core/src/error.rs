use thiserror::Error;

#[derive(Debug, Error, Clone)]
#[cfg_attr(feature = "ffi", derive(uniffi::Error))]
#[cfg_attr(feature = "ffi", uniffi(flat_error))]
pub enum VestenError {
    #[error("{0}")]
    Crypto(String),
    #[error("{0}")]
    Network(String),
    #[error("{message}")]
    Api { status: u16, code: String, message: String },
    #[error("{0}")]
    Serialization(String),
    #[error("{0}")]
    InvalidInput(String),
}

pub fn sanitize_network_error(err: &reqwest::Error) -> String {
    if err.is_timeout() {
        return "The request timed out. Please try again.".to_string();
    }
    if err.is_connect() {
        return "Could not reach Vesten. Check your internet connection and try again.".to_string();
    }
    if err.is_decode() || err.is_body() {
        return "Received an incomplete response. Please try again.".to_string();
    }
    "Could not connect right now. Check your connection and try again.".to_string()
}

pub fn sanitize_http_message(status: u16, raw: Option<String>) -> String {
    if status >= 500 {
        return "Something went wrong on our side. Please try again.".to_string();
    }
    if let Some(msg) = raw {
        let cleaned = sanitize_error_text(&msg);
        if cleaned != "Something went wrong. Please try again." {
            return cleaned;
        }
    }
    match status {
        400 => "Please check your details and try again.".to_string(),
        401 => "Please sign in again to continue.".to_string(),
        403 => "You do not have permission to do that.".to_string(),
        404 => "We could not find what you asked for.".to_string(),
        409 => "That conflicts with existing data. Refresh and try again.".to_string(),
        413 => "That file is too large to upload.".to_string(),
        429 => "Too many attempts. Please wait a moment and try again.".to_string(),
        _ => "The request could not be completed. Please try again.".to_string(),
    }
}

pub fn sanitize_error_text(raw: &str) -> String {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return "Something went wrong. Please try again.".to_string();
    }
    let lower = trimmed.to_ascii_lowercase();
    let sensitive_markers = [
        "http://",
        "https://",
        "ws://",
        "wss://",
        "error sending request",
        "builder error",
        "status code",
        "tcp connect",
        "dns error",
        "failed to lookup",
        "certificate",
        "tls",
        "rustls",
        "reqwest",
        "hyper",
        "serde",
        "json error",
        "unexpected eof",
        "connection refused",
        "connection reset",
        "broken pipe",
        "os error",
        "/api/",
        "postgres",
        "sqlstate",
        "syntax error at",
        "stack trace",
        "traceback",
        "localhost",
        "127.0.0.1",
    ];
    if sensitive_markers.iter().any(|marker| lower.contains(marker)) {
        if lower.contains("timeout") || lower.contains("timed out") {
            return "The request timed out. Please try again.".to_string();
        }
        if lower.contains("error sending request")
            || lower.contains("connect")
            || lower.contains("dns")
            || lower.contains("lookup")
            || lower.contains("offline")
        {
            return "Could not reach Vesten. Check your internet connection and try again.".to_string();
        }
        return "Something went wrong. Please try again.".to_string();
    }
    if trimmed.len() > 180 || trimmed.contains('\n') || trimmed.contains('{') || trimmed.contains('}') {
        return "Something went wrong. Please try again.".to_string();
    }
    trimmed.to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn masks_reqwest_url_leak() {
        let msg = sanitize_error_text("error sending request for url (https://vesten.tech/api/me)");
        assert!(!msg.contains("http"));
        assert!(!msg.contains("vesten.tech"));
        assert!(msg.contains("Check your internet connection"));
    }

    #[test]
    fn masks_internal_and_5xx_errors() {
        assert_eq!(
            sanitize_http_message(502, Some("Bad gateway https://internal/api/x".to_string())),
            "Something went wrong on our side. Please try again."
        );
        assert_eq!(
            sanitize_error_text("SQLSTATE 42P01 relation users does not exist"),
            "Something went wrong. Please try again."
        );
    }

    #[test]
    fn keeps_clean_user_messages() {
        assert_eq!(
            sanitize_error_text("That handle is already taken."),
            "That handle is already taken."
        );
    }
}

use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;
use vesten_core::api::ApiClient;
use vesten_core::error::{sanitize_error_text, sanitize_network_error};
use vesten_core::types::UpdateInfo;
use vesten_core::updater::{is_newer_version, verify_minisign, UPDATER_PUBKEY_B64};

pub const DESKTOP_VERSION: &str = env!("CARGO_PKG_VERSION");

static UPDATE_IN_FLIGHT: AtomicBool = AtomicBool::new(false);

pub async fn check_latest_update(origin: &str) -> Result<Option<UpdateInfo>, String> {
    let api = ApiClient::new(origin).map_err(|e| sanitize_error_text(&e.to_string()))?;
    let info = api
        .latest_update()
        .await
        .map_err(|e| sanitize_error_text(&e.to_string()))?;
    if let Some(version) = &info.version {
        if is_newer_version(version, DESKTOP_VERSION) {
            return Ok(Some(info));
        }
    }
    Ok(None)
}

pub fn platform_asset_url(info: &UpdateInfo) -> Option<(String, String, u64)> {
    let assets = info.assets.as_ref()?;
    #[cfg(target_os = "windows")]
    if let Some(a) = &assets.windows {
        return Some((a.name.clone(), a.url.clone(), a.size));
    }
    #[cfg(target_os = "macos")]
    if let Some(a) = &assets.macos {
        return Some((a.name.clone(), a.url.clone(), a.size));
    }
    #[cfg(target_os = "linux")]
    if let Some(a) = &assets.linux_app_image {
        return Some((a.name.clone(), a.url.clone(), a.size));
    } else if let Some(a) = &assets.linux_deb {
        return Some((a.name.clone(), a.url.clone(), a.size));
    } else if let Some(a) = &assets.linux_tar {
        return Some((a.name.clone(), a.url.clone(), a.size));
    } else if let Some(a) = &assets.linux_rpm {
        return Some((a.name.clone(), a.url.clone(), a.size));
    }
    None
}

struct InFlightGuard;
impl Drop for InFlightGuard {
    fn drop(&mut self) {
        UPDATE_IN_FLIGHT.store(false, Ordering::SeqCst);
    }
}

pub async fn download_and_verify_update(
    name: String,
    url: String,
    expected_size: u64,
) -> Result<PathBuf, String> {
    if UPDATE_IN_FLIGHT
        .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
        .is_err()
    {
        return Err("Update download is already in progress.".to_string());
    }
    let _guard = InFlightGuard;

    let client = reqwest::Client::builder()
        .user_agent(format!("Vesten-Native/{DESKTOP_VERSION}"))
        .connect_timeout(Duration::from_secs(10))
        .timeout(Duration::from_secs(120))
        .build()
        .map_err(|e| sanitize_network_error(&e))?;
    let resp = client
        .get(&url)
        .send()
        .await
        .map_err(|e| sanitize_network_error(&e))?;
    if !resp.status().is_success() {
        return Err("Could not download the update right now. Please try again later.".to_string());
    }
    let bytes = resp
        .bytes()
        .await
        .map_err(|e| sanitize_network_error(&e))?;
    if bytes.len() < 100_000 || (expected_size > 0 && bytes.len() as u64 != expected_size) {
        return Err("Downloaded update was incomplete. Please try again.".to_string());
    }
    let sig_url = format!("{url}.sig");
    if let Ok(sig_resp) = client.get(&sig_url).send().await {
        if sig_resp.status().is_success() {
            if let Ok(sig_text) = sig_resp.text().await {
                verify_minisign(&bytes, &sig_text, UPDATER_PUBKEY_B64)
                    .map_err(|_| "Update signature check failed.".to_string())?;
            }
        }
    }
    let dir = dirs::download_dir()
        .or_else(dirs::cache_dir)
        .ok_or_else(|| "No writable folder found.".to_string())?;
    let safe_name = std::path::Path::new(&name)
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("vesten-update");
    let part_path = dir.join(format!("{safe_name}.part"));
    let final_path = dir.join(safe_name);
    std::fs::write(&part_path, &bytes).map_err(|_| "Could not save the update file.".to_string())?;
    if let Err(_) = std::fs::rename(&part_path, &final_path) {
        let _ = std::fs::copy(&part_path, &final_path);
        let _ = std::fs::remove_file(&part_path);
    }
    let _ = open::that(&final_path);
    Ok(final_path)
}

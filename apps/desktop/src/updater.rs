use futures_util::StreamExt;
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
    if let Some(a) = &assets.macos_zip {
        return Some((a.name.clone(), a.url.clone(), a.size));
    } else if let Some(a) = &assets.macos {
        return Some((a.name.clone(), a.url.clone(), a.size));
    }
    #[cfg(target_os = "linux")]
    {
        let running_appimage = std::env::var_os("APPIMAGE").is_some();
        if running_appimage {
            if let Some(a) = &assets.linux_app_image {
                return Some((a.name.clone(), a.url.clone(), a.size));
            }
        }
        if let Some(a) = &assets.linux_deb {
            return Some((a.name.clone(), a.url.clone(), a.size));
        } else if let Some(a) = &assets.linux_rpm {
            return Some((a.name.clone(), a.url.clone(), a.size));
        } else if let Some(a) = &assets.linux_tar {
            return Some((a.name.clone(), a.url.clone(), a.size));
        } else if let Some(a) = &assets.linux_app_image {
            return Some((a.name.clone(), a.url.clone(), a.size));
        }
    }
    None
}

struct InFlightGuard;
impl Drop for InFlightGuard {
    fn drop(&mut self) {
        UPDATE_IN_FLIGHT.store(false, Ordering::SeqCst);
    }
}

pub fn sums_asset_url(info: &UpdateInfo) -> Option<String> {
    info.assets.as_ref()?.sha256sums.as_ref().map(|a| a.url.clone())
}

pub async fn download_and_verify_update(
    name: String,
    url: String,
    expected_size: u64,
    sums_url: Option<String>,
) -> Result<(PathBuf, bool), String> {
    if UPDATE_IN_FLIGHT
        .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
        .is_err()
    {
        return Err("Update download is already in progress.".to_string());
    }
    let _guard = InFlightGuard;

    let client = reqwest::Client::builder()
        .user_agent(format!("Vesten-Native/{DESKTOP_VERSION}"))
        .connect_timeout(Duration::from_secs(15))
        .read_timeout(Duration::from_secs(45))
        .timeout(Duration::from_secs(300))
        .build()
        .map_err(|e| sanitize_network_error(&e))?;
    let mut last_err = String::from("Could not download the update right now. Please try again later.");
    let mut bytes = Vec::new();
    for attempt in 0..2 {
        match client.get(&url).send().await {
            Ok(resp) if resp.status().is_success() => {
                let mut stream = resp.bytes_stream();
                let mut buf = if expected_size > 0 && expected_size < 100_000_000 {
                    Vec::with_capacity(expected_size as usize)
                } else {
                    Vec::new()
                };
                let mut failed = false;
                while let Some(chunk_res) = stream.next().await {
                    match chunk_res {
                        Ok(chunk) => buf.extend_from_slice(&chunk),
                        Err(e) => {
                            last_err = sanitize_network_error(&e);
                            failed = true;
                            break;
                        }
                    }
                }
                if !failed {
                    bytes = buf;
                    break;
                }
            }
            Ok(_) => {
                last_err = "Could not download the update right now. Please try again later.".to_string();
            }
            Err(e) => {
                last_err = sanitize_network_error(&e);
            }
        }
        if attempt == 0 {
            tokio::time::sleep(Duration::from_millis(800)).await;
        }
    }
    if bytes.is_empty() {
        return Err(last_err);
    }
    if bytes.len() < 100_000 || (expected_size > 0 && bytes.len() as u64 != expected_size) {
        return Err("Downloaded update was incomplete. Please try again.".to_string());
    }
    let Some(sums_url) = sums_url else {
        return Err("Update verification is unavailable for this release. Please try again later.".to_string());
    };
    let sums_text = client
        .get(&sums_url)
        .send()
        .await
        .map_err(|_| "Could not verify the update checksum.".to_string())?
        .error_for_status()
        .map_err(|_| "Could not verify the update checksum.".to_string())?
        .text()
        .await
        .map_err(|_| "Could not verify the update checksum.".to_string())?;
    let expected_hash = sums_text
        .lines()
        .filter_map(|line| {
            let mut parts = line.split_whitespace();
            let hash = parts.next()?;
            let file = parts.next()?.trim_start_matches('*');
            (file == name).then(|| hash.to_string())
        })
        .next()
        .ok_or_else(|| "Update checksum was not found for this release.".to_string())?;
    let actual_hash = {
        use sha2::Digest;
        format!("{:x}", sha2::Sha256::digest(&bytes))
    };
    if !actual_hash.eq_ignore_ascii_case(&expected_hash) {
        return Err("Update checksum did not match. The download may be corrupted.".to_string());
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
    let should_exit = apply_downloaded_update(&final_path);
    Ok((final_path, should_exit))
}

#[cfg(target_os = "windows")]
pub fn maybe_run_windows_update_helper() -> bool {
    use std::io::Write;
    use std::os::windows::process::CommandExt;
    use std::process::Command;
    let args: Vec<String> = std::env::args().collect();
    if args.get(1).map(|s| s.as_str()) != Some("--finish-update") {
        return false;
    }
    let Some(setup_str) = args.get(2) else {
        return true;
    };
    let Some(target_str) = args.get(3) else {
        return true;
    };
    let setup_path = std::path::PathBuf::from(setup_str);
    let target_exe = std::path::PathBuf::from(target_str);
    let log_path = dirs::data_local_dir().map(|d| d.join("Vesten").join("updater.log"));
    let log = |line: &str| {
        if let Some(p) = &log_path {
            if let Some(parent) = p.parent() {
                let _ = std::fs::create_dir_all(parent);
            }
            if let Ok(mut f) = std::fs::OpenOptions::new().create(true).append(true).open(p) {
                let _ = writeln!(f, "{line}");
            }
        }
    };
    log("Updater helper started.");
    for _ in 0..100 {
        if !target_exe.exists()
            || std::fs::OpenOptions::new()
                .write(true)
                .open(&target_exe)
                .is_ok()
        {
            break;
        }
        std::thread::sleep(Duration::from_millis(250));
    }
    let mut installed = false;
    for attempt in 0..2 {
        let mut cmd = Command::new(&setup_path);
        cmd.arg("/S").creation_flags(0x08000000);
        if let Some(dir) = target_exe.parent() {
            cmd.arg(format!("/D={}", dir.to_string_lossy()));
        }
        match cmd.status() {
            Ok(st) if st.success() => {
                log(&format!("Silent installer exited ok on attempt {}.", attempt + 1));
                installed = true;
                break;
            }
            Ok(st) => {
                log(&format!("Silent installer exited {:?} on attempt {}.", st.code(), attempt + 1));
            }
            Err(e) => {
                log(&format!("Silent installer failed to spawn: {e}"));
            }
        }
        if attempt == 0 {
            std::thread::sleep(Duration::from_millis(1500));
        }
    }
    if installed {
        std::thread::sleep(Duration::from_millis(300));
        match Command::new(&target_exe).spawn() {
            Ok(_) => log("Relaunched updated Vesten.exe."),
            Err(e) => log(&format!("Failed to relaunch Vesten.exe: {e}")),
        }
    } else {
        log("Falling back to interactive installer.");
        let _ = Command::new(&setup_path).spawn();
    }
    true
}

#[cfg(not(target_os = "windows"))]
pub fn maybe_run_windows_update_helper() -> bool {
    false
}

#[cfg(target_os = "windows")]
fn apply_downloaded_update(final_path: &std::path::Path) -> bool {
    use std::os::windows::process::CommandExt;
    use std::process::Command;
    let file_name = final_path
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    let installed_exe = dirs::data_local_dir()
        .map(|d| d.join("Programs").join("Vesten").join("Vesten.exe"));
    let running_exe = std::env::current_exe().ok();
    let running_installed = running_exe
        .as_ref()
        .zip(installed_exe.as_ref())
        .map(|(cur, inst)| cur.to_string_lossy().eq_ignore_ascii_case(&inst.to_string_lossy()))
        .unwrap_or(false);
    if file_name.ends_with("-setup.exe") && running_installed {
        if let (Some(cur_exe), Some(target_exe)) = (running_exe, installed_exe) {
            let helper_path = std::env::temp_dir().join("vesten-updater-helper.exe");
            let _ = std::fs::remove_file(&helper_path);
            if std::fs::copy(&cur_exe, &helper_path).is_ok() {
                if Command::new(&helper_path)
                    .arg("--finish-update")
                    .arg(final_path)
                    .arg(&target_exe)
                    .creation_flags(0x08000000)
                    .spawn()
                    .is_ok()
                {
                    return true;
                }
            }
        }
    }
    let _ = open::that(final_path);
    false
}

#[cfg(target_os = "macos")]
fn apply_downloaded_update(final_path: &std::path::Path) -> bool {
    use std::process::Command;
    let is_zip = final_path
        .extension()
        .and_then(|s| s.to_str())
        .map(|s| s.eq_ignore_ascii_case("zip"))
        .unwrap_or(false);
    if is_zip {
        let app_bundle = std::env::current_exe().ok().and_then(|exe| {
            let contents = exe.parent()?.parent()?;
            let app = contents.parent()?;
            (app.extension().and_then(|s| s.to_str()) == Some("app")).then(|| app.to_path_buf())
        });
        if let Some(target_app) = app_bundle {
            let stage = std::env::temp_dir().join(format!("vesten-update-{}", std::process::id()));
            let _ = std::fs::remove_dir_all(&stage);
            if std::fs::create_dir_all(&stage).is_ok() {
                let ok = Command::new("ditto")
                    .args(["-x", "-k", &final_path.to_string_lossy(), &stage.to_string_lossy()])
                    .status()
                    .map(|s| s.success())
                    .unwrap_or(false);
                let extracted_app = stage.join("Vesten.app");
                let parent_writable = target_app
                    .parent()
                    .map(|p| {
                        let probe = p.join(format!(".vesten-write-{}", std::process::id()));
                        let w = std::fs::write(&probe, b"").is_ok();
                        let _ = std::fs::remove_file(&probe);
                        w
                    })
                    .unwrap_or(false);
                if ok && extracted_app.exists() && parent_writable {
                    let src = extracted_app.to_string_lossy().replace('\'', "'\\''");
                    let dst = target_app.to_string_lossy().replace('\'', "'\\''");
                    let stg = stage.to_string_lossy().replace('\'', "'\\''");
                    let script = format!(
                        "sleep 2 && rm -rf '{dst}' && ditto '{src}' '{dst}' && open '{dst}' && rm -rf '{stg}'"
                    );
                    if Command::new("sh").args(["-c", &script]).spawn().is_ok() {
                        return true;
                    }
                }
            }
        }
    }
    let _ = open::that(final_path);
    false
}

#[cfg(target_os = "linux")]
fn apply_downloaded_update(final_path: &std::path::Path) -> bool {
    use std::os::unix::fs::PermissionsExt;
    use std::process::Command;
    let file_name = final_path
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    if file_name.ends_with(".appimage") {
        if let Some(target_appimage) = std::env::var_os("APPIMAGE").map(PathBuf::from) {
            let src = final_path.to_string_lossy().replace('\'', "'\\''");
            let dst = target_appimage.to_string_lossy().replace('\'', "'\\''");
            let _ = std::fs::set_permissions(final_path, std::fs::Permissions::from_mode(0o755));
            let script = format!("sleep 2 && cp -f '{src}' '{dst}' && chmod +x '{dst}' && '{dst}' >/dev/null 2>&1 &");
            if Command::new("sh").args(["-c", &script]).spawn().is_ok() {
                return true;
            }
        }
    } else if file_name.ends_with(".tar.gz") {
        let stage = std::env::temp_dir().join(format!("vesten-update-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&stage);
        if std::fs::create_dir_all(&stage).is_ok() {
            let extracted = Command::new("tar")
                .args(["-xzf", &final_path.to_string_lossy(), "-C", &stage.to_string_lossy()])
                .status()
                .map(|s| s.success())
                .unwrap_or(false);
            let new_bin = stage.join("vesten");
            let installer = stage.join("install.sh");
            if extracted && new_bin.exists() {
                if let Ok(cur_exe) = std::env::current_exe() {
                    let parent_writable = cur_exe
                        .parent()
                        .map(|p| {
                            let probe = p.join(format!(".vesten-write-{}", std::process::id()));
                            let w = std::fs::write(&probe, b"").is_ok();
                            let _ = std::fs::remove_file(&probe);
                            w
                        })
                        .unwrap_or(false);
                    let src = new_bin.to_string_lossy().replace('\'', "'\\''");
                    let dst = cur_exe.to_string_lossy().replace('\'', "'\\''");
                    let stg = stage.to_string_lossy().replace('\'', "'\\''");
                    if parent_writable {
                        let script = format!(
                            "sleep 2 && install -m 0755 '{src}' '{dst}' && rm -rf '{stg}' && '{dst}' >/dev/null 2>&1 &"
                        );
                        if Command::new("sh").args(["-c", &script]).spawn().is_ok() {
                            return true;
                        }
                    } else if installer.exists() {
                        let inst = installer.to_string_lossy().replace('\'', "'\\''");
                        let script = format!(
                            "sleep 2 && sh '{inst}' && rm -rf '{stg}' && \"$HOME/.local/bin/vesten\" >/dev/null 2>&1 &"
                        );
                        if Command::new("sh").args(["-c", &script]).spawn().is_ok() {
                            return true;
                        }
                    }
                }
            }
        }
    }
    let _ = open::that(final_path);
    false
}

#[cfg(not(any(target_os = "windows", target_os = "macos", target_os = "linux")))]
fn apply_downloaded_update(final_path: &std::path::Path) -> bool {
    let _ = open::that(final_path);
    false
}

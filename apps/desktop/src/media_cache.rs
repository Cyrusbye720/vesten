use std::fs;
use std::path::PathBuf;
use std::time::{Duration, SystemTime};

const TTL: Duration = Duration::from_secs(24 * 60 * 60);
const MAX_BYTES: u64 = 64 * 1024 * 1024;
const MAX_ITEM_BYTES: usize = 12 * 1024 * 1024;

fn cache_dir() -> Option<PathBuf> {
    dirs::cache_dir().map(|d| d.join("Vesten").join("media_tmp"))
}

fn entry_path(media_id: &str) -> Option<PathBuf> {
    if media_id.is_empty() || media_id.contains('/') || media_id.contains('\\') || media_id.contains("..") {
        return None;
    }
    cache_dir().map(|d| d.join(media_id))
}

#[allow(dead_code)]
pub fn read(media_id: &str) -> Option<Vec<u8>> {
    let path = entry_path(media_id)?;
    let meta = fs::metadata(&path).ok()?;
    let modified = meta.modified().ok()?;
    if SystemTime::now().duration_since(modified).unwrap_or_default() > TTL {
        let _ = fs::remove_file(&path);
        return None;
    }
    fs::read(&path).ok()
}

#[allow(dead_code)]
pub fn write(media_id: &str, bytes: &[u8]) {
    if bytes.is_empty() || bytes.len() > MAX_ITEM_BYTES {
        return;
    }
    let Some(dir) = cache_dir() else { return };
    let Some(path) = entry_path(media_id) else { return };
    if fs::create_dir_all(&dir).is_err() {
        return;
    }
    let _ = fs::write(&path, bytes);
    prune(&dir);
}

#[allow(dead_code)]
pub fn clear_all() {
    if let Some(dir) = cache_dir() {
        let _ = fs::remove_dir_all(&dir);
    }
}

fn prune(dir: &PathBuf) {
    let Ok(rd) = fs::read_dir(dir) else { return };
    let now = SystemTime::now();
    let mut files: Vec<(PathBuf, u64, SystemTime)> = Vec::new();
    let mut total: u64 = 0;
    for entry in rd.flatten() {
        let path = entry.path();
        if let Ok(meta) = entry.metadata() {
            if !meta.is_file() {
                continue;
            }
            let modified = meta.modified().unwrap_or(now);
            if now.duration_since(modified).unwrap_or_default() > TTL {
                let _ = fs::remove_file(&path);
                continue;
            }
            let len = meta.len();
            total = total.saturating_add(len);
            files.push((path, len, modified));
        }
    }
    if total <= MAX_BYTES {
        return;
    }
    files.sort_by_key(|item| item.2);
    for (path, len, _) in files {
        if total <= MAX_BYTES {
            break;
        }
        let _ = fs::remove_file(&path);
        total = total.saturating_sub(len);
    }
}

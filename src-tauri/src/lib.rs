use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use std::collections::hash_map::DefaultHasher;
use std::fs;
use std::hash::{Hash, Hasher};
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;
use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindowBuilder};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BearConfig {
    pub subdomain: String,
    pub api_key: String,
    #[serde(default)]
    pub sync_dir: String,
    #[serde(default = "default_true")]
    pub auto_sync_on_save: bool,
    #[serde(default = "default_sync_format")]
    pub sync_format: String,
    #[serde(default = "default_request_interval_ms")]
    pub request_interval_ms: u64,
}

fn default_true() -> bool {
    true
}

fn default_sync_format() -> String {
    "bear".to_string()
}

fn default_request_interval_ms() -> u64 {
    1100
}

impl Default for BearConfig {
    fn default() -> Self {
        Self {
            subdomain: String::new(),
            api_key: String::new(),
            sync_dir: String::new(),
            auto_sync_on_save: true,
            sync_format: default_sync_format(),
            request_interval_ms: default_request_interval_ms(),
        }
    }
}

#[derive(Debug, Serialize)]
pub struct BearHttpResponse {
    pub status: u16,
    pub body: String,
    pub retry_after: Option<u64>,
}

#[derive(Debug, Serialize)]
pub struct LocalMdFile {
    pub relative_path: String,
    pub subdir: String,
    pub filename: String,
    pub content: String,
    pub modified_ms: u64,
}

#[derive(Debug, Serialize)]
pub struct LocalStoreSnapshot {
    pub files: Vec<LocalMdFile>,
    pub index: Value,
}

fn config_path(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_config_dir()
        .map_err(|e| format!("Failed to resolve app config directory: {e}"))?;
    fs::create_dir_all(&dir)
        .map_err(|e| format!("Failed to create app config directory: {e}"))?;
    Ok(dir.join("bearmark-config.json"))
}

fn expand_tilde(raw: &str) -> PathBuf {
    let trimmed = raw.trim();
    if trimmed == "~" || trimmed.starts_with("~/") {
        if let Ok(home) = std::env::var("HOME") {
            let rest = trimmed.trim_start_matches('~').trim_start_matches('/');
            return PathBuf::from(home).join(rest);
        }
    }
    PathBuf::from(trimmed)
}

fn index_file_path(base_dir: &Path) -> PathBuf {
    base_dir.join(".bearmark-index.json")
}

fn read_index_map(base_dir: &Path) -> Map<String, Value> {
    let path = index_file_path(base_dir);
    let Ok(text) = fs::read_to_string(&path) else {
        return Map::new();
    };
    match serde_json::from_str::<Value>(&text) {
        Ok(Value::Object(map)) => map,
        _ => Map::new(),
    }
}

fn write_index_map(base_dir: &Path, map: &Map<String, Value>) {
    let path = index_file_path(base_dir);
    if let Ok(text) = serde_json::to_string_pretty(&Value::Object(map.clone())) {
        let _ = fs::write(path, text);
    }
}

fn cleanup_stale_uid_files(
    base_dir: &Path,
    uid: &str,
    keep_rel: &str,
    keep_path: &Path,
    index: &mut Map<String, Value>,
) {
    if uid.trim().is_empty() {
        return;
    }

    // Remove stale entries tracked in index with the same uid (case-insensitive safe for macOS APFS)
    let keep_lower = keep_rel.to_lowercase();
    let stale_keys: Vec<String> = index
        .iter()
        .filter(|(k, v)| {
            k.as_str() != keep_rel
                && v.get("uid").and_then(|u| u.as_str()) == Some(uid)
        })
        .map(|(k, _)| k.clone())
        .collect();

    for key in stale_keys {
        index.remove(&key);
        if key.to_lowercase() != keep_lower {
            let stale_path = base_dir.join(&key);
            if stale_path != keep_path && stale_path.is_file() {
                let _ = fs::remove_file(&stale_path);
            }
        }
    }

    // Also check YAML frontmatter uid in case index didn't exist yet
    let needle = format!("uid: \"{}\"", uid);
    for sub in ["posts", "pages"] {
        let dir = base_dir.join(sub);
        let Ok(entries) = fs::read_dir(&dir) else {
            continue;
        };
        for entry in entries.flatten() {
            let path = entry.path();
            if path == keep_path || !path.is_file() {
                continue;
            }
            if path.extension().and_then(|e| e.to_str()) != Some("md") {
                continue;
            }
            if let Ok(text) = fs::read_to_string(&path) {
                if text.starts_with("---\n")
                    && text.lines().take(25).any(|l| l.trim() == needle)
                {
                    let _ = fs::remove_file(&path);
                }
            }
        }
    }
}

#[tauri::command]
fn load_config(app: AppHandle) -> Result<BearConfig, String> {
    let path = config_path(&app)?;
    if !path.exists() {
        return Ok(BearConfig::default());
    }
    let content = fs::read_to_string(&path)
        .map_err(|e| format!("Failed to read config: {e}"))?;
    serde_json::from_str(&content)
        .map_err(|e| format!("Failed to parse config: {e}"))
}

#[tauri::command]
fn save_config(app: AppHandle, config: BearConfig) -> Result<(), String> {
    let path = config_path(&app)?;
    let content = serde_json::to_string_pretty(&config)
        .map_err(|e| format!("Failed to serialize config: {e}"))?;
    fs::write(&path, content)
        .map_err(|e| format!("Failed to write config: {e}"))?;

    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = fs::set_permissions(&path, fs::Permissions::from_mode(0o600));
    }

    Ok(())
}

#[tauri::command]
fn get_default_sync_dir(app: AppHandle) -> Result<String, String> {
    if let Ok(doc_dir) = app.path().document_dir() {
        return Ok(doc_dir.join("BearMark").to_string_lossy().to_string());
    }
    if let Ok(home) = std::env::var("HOME") {
        return Ok(PathBuf::from(home)
            .join("Documents")
            .join("BearMark")
            .to_string_lossy()
            .to_string());
    }
    Err("無法取得預設文件目錄".into())
}

#[tauri::command]
fn list_local_posts(sync_dir: String) -> Result<LocalStoreSnapshot, String> {
    if sync_dir.trim().is_empty() {
        return Ok(LocalStoreSnapshot {
            files: Vec::new(),
            index: Value::Object(Map::new()),
        });
    }
    let base_dir = expand_tilde(&sync_dir);
    let index_map = read_index_map(&base_dir);
    let mut files = Vec::new();

    for sub in ["posts", "pages"] {
        let dir = base_dir.join(sub);
        let Ok(entries) = fs::read_dir(&dir) else {
            continue;
        };
        for entry in entries.flatten() {
            let path = entry.path();
            if !path.is_file() {
                continue;
            }
            if path.extension().and_then(|e| e.to_str()) != Some("md") {
                continue;
            }
            let Some(filename) = path.file_name().and_then(|n| n.to_str()) else {
                continue;
            };
            let Ok(content) = fs::read_to_string(&path) else {
                continue;
            };
            let modified_ms = fs::metadata(&path)
                .and_then(|m| m.modified())
                .ok()
                .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                .map(|d| d.as_millis() as u64)
                .unwrap_or(0);

            files.push(LocalMdFile {
                relative_path: format!("{sub}/{filename}"),
                subdir: sub.to_string(),
                filename: filename.to_string(),
                content,
                modified_ms,
            });
        }
    }

    Ok(LocalStoreSnapshot {
        files,
        index: Value::Object(index_map),
    })
}

#[tauri::command]
fn write_local_post(
    sync_dir: String,
    subdir: String,
    filename: String,
    uid: String,
    content: String,
    meta_json: Option<String>,
    previous_relative_path: Option<String>,
) -> Result<String, String> {
    if sync_dir.trim().is_empty() {
        return Err("尚未設定本地同步資料夾".into());
    }
    let base_dir = expand_tilde(&sync_dir);
    let safe_subdir = match subdir.as_str() {
        "pages" => "pages",
        _ => "posts",
    };
    let target_dir = base_dir.join(safe_subdir);
    fs::create_dir_all(&target_dir)
        .map_err(|e| format!("建立同步資料夾失敗: {e}"))?;

    let safe_name = filename
        .chars()
        .filter(|c| !matches!(c, '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|'))
        .collect::<String>();
    let final_name = if safe_name.ends_with(".md") {
        safe_name
    } else {
        format!("{safe_name}.md")
    };

    let rel_path = format!("{safe_subdir}/{final_name}");
    let target_path = target_dir.join(&final_name);

    // 1. Write target file FIRST so an error never deletes the previous file
    fs::write(&target_path, content)
        .map_err(|e| format!("寫入本地檔案失敗: {e}"))?;

    // 2. Clean up old filename / stale UID files AFTER write succeeds (case-insensitive safe for macOS APFS)
    let mut index_map = read_index_map(&base_dir);
    let rel_lower = rel_path.to_lowercase();
    if let Some(prev_rel) = previous_relative_path {
        let trimmed = prev_rel.trim();
        if !trimmed.is_empty() && !trimmed.contains("..") && trimmed != rel_path {
            index_map.remove(trimmed);
            if trimmed.to_lowercase() != rel_lower {
                let prev_path = base_dir.join(trimmed);
                if prev_path != target_path && prev_path.is_file() {
                    let _ = fs::remove_file(&prev_path);
                }
            }
        }
    }
    cleanup_stale_uid_files(&base_dir, &uid, &rel_path, &target_path, &mut index_map);

    if let Some(meta_str) = meta_json {
        if let Ok(meta_val) = serde_json::from_str::<Value>(&meta_str) {
            index_map.insert(rel_path, meta_val);
            write_index_map(&base_dir, &index_map);
        }
    }

    Ok(target_path.to_string_lossy().to_string())
}

#[tauri::command]
fn update_local_index(sync_dir: String, entries_json: String) -> Result<usize, String> {
    if sync_dir.trim().is_empty() {
        return Err("尚未設定本地同步資料夾".into());
    }
    let base_dir = expand_tilde(&sync_dir);
    fs::create_dir_all(&base_dir)
        .map_err(|e| format!("建立同步資料夾失敗: {e}"))?;

    let incoming = serde_json::from_str::<Value>(&entries_json)
        .map_err(|e| format!("解析索引資料失敗: {e}"))?;
    let Some(incoming_obj) = incoming.as_object() else {
        return Err("索引資料格式必須為 JSON Object".into());
    };

    let mut index_map = read_index_map(&base_dir);
    let mut updated = 0usize;
    for (k, v) in incoming_obj {
        index_map.insert(k.clone(), v.clone());
        updated += 1;
    }
    write_index_map(&base_dir, &index_map);
    Ok(updated)
}

#[tauri::command]
fn delete_local_post(
    sync_dir: String,
    relative_path: Option<String>,
    uid: Option<String>,
) -> Result<(), String> {
    if sync_dir.trim().is_empty() {
        return Ok(());
    }
    let base_dir = expand_tilde(&sync_dir);
    let mut index_map = read_index_map(&base_dir);

    if let Some(rel) = relative_path {
        if !rel.trim().is_empty() && !rel.contains("..") {
            let full = base_dir.join(&rel);
            if full.is_file() {
                let _ = fs::remove_file(&full);
            }
            index_map.remove(&rel);
        }
    }

    if let Some(u) = uid {
        if !u.trim().is_empty() {
            let matching: Vec<String> = index_map
                .iter()
                .filter(|(_, v)| v.get("uid").and_then(|x| x.as_str()) == Some(u.as_str()))
                .map(|(k, _)| k.clone())
                .collect();
            for key in matching {
                index_map.remove(&key);
                let full = base_dir.join(&key);
                if full.is_file() {
                    let _ = fs::remove_file(&full);
                }
            }
        }
    }

    write_index_map(&base_dir, &index_map);
    Ok(())
}

#[tauri::command]
fn open_bear_media_window(app: AppHandle, subdomain: String) -> Result<(), String> {
    let clean_sub = subdomain.trim().trim_matches('/');
    let url_str = if clean_sub.is_empty() {
        "https://bearblog.dev/dashboard/media/".to_string()
    } else {
        format!("https://bearblog.dev/{clean_sub}/dashboard/media/")
    };

    if let Some(existing) = app.get_webview_window("bear-media") {
        let _ = existing.unminimize();
        let _ = existing.set_focus();
        return Ok(());
    }

    let parsed = tauri::Url::parse(&url_str)
        .map_err(|e| format!("無效的 Bear Blog 媒體庫網址: {e}"))?;

    WebviewWindowBuilder::new(&app, "bear-media", WebviewUrl::External(parsed))
        .title("Bear Blog 媒體庫（登入後可直接上傳圖片）")
        .inner_size(1040.0, 740.0)
        .resizable(true)
        .build()
        .map_err(|e| format!("開啟 Bear Blog 媒體庫視窗失敗: {e}"))?;

    Ok(())
}

fn image_map_path(base_dir: &Path) -> PathBuf {
    base_dir.join(".bearmark-images.json")
}

fn read_image_map(base_dir: &Path) -> Map<String, Value> {
    let path = image_map_path(base_dir);
    let Ok(text) = fs::read_to_string(&path) else {
        return Map::new();
    };
    match serde_json::from_str::<Value>(&text) {
        Ok(Value::Object(map)) => map,
        _ => Map::new(),
    }
}

fn write_image_map(base_dir: &Path, map: &Map<String, Value>) {
    let path = image_map_path(base_dir);
    if let Ok(text) = serde_json::to_string_pretty(&Value::Object(map.clone())) {
        let _ = fs::write(path, text);
    }
}

fn guess_image_ext(url: &str, content_type: Option<&str>) -> String {
    if let Some(ct) = content_type {
        let lower = ct.to_lowercase();
        if lower.contains("png") {
            return "png".into();
        }
        if lower.contains("jpeg") || lower.contains("jpg") {
            return "jpg".into();
        }
        if lower.contains("webp") {
            return "webp".into();
        }
        if lower.contains("gif") {
            return "gif".into();
        }
        if lower.contains("svg") {
            return "svg".into();
        }
        if lower.contains("avif") {
            return "avif".into();
        }
    }
    let clean = url.split('?').next().unwrap_or(url);
    if let Some(ext) = Path::new(clean).extension().and_then(|e| e.to_str()) {
        let lower = ext.to_lowercase();
        if matches!(
            lower.as_str(),
            "png" | "jpg" | "jpeg" | "webp" | "gif" | "svg" | "avif" | "ico"
        ) {
            return lower;
        }
    }
    "png".into()
}

fn build_safe_image_filename(url: &str, ext: &str) -> String {
    let clean = url.split('?').next().unwrap_or(url);
    let stem = Path::new(clean)
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("image");
    let safe_stem: String = stem
        .chars()
        .filter(|c| c.is_alphanumeric() || *c == '-' || *c == '_')
        .take(48)
        .collect();

    let mut hasher = DefaultHasher::new();
    url.hash(&mut hasher);
    let short_hash = format!("{:x}", hasher.finish());
    let short_hash = &short_hash[..short_hash.len().min(8)];

    let prefix = if safe_stem.is_empty() {
        "img".to_string()
    } else {
        safe_stem
    };
    format!("{prefix}-{short_hash}.{ext}")
}

#[derive(Debug, Serialize)]
pub struct DownloadedImageResult {
    pub relative_path: String,
    pub skipped: bool,
}

#[tauri::command]
async fn download_image_to_local(
    sync_dir: String,
    url: String,
) -> Result<DownloadedImageResult, String> {
    if sync_dir.trim().is_empty() {
        return Err("尚未設定本地同步資料夾".into());
    }
    let trimmed_url = url.trim();
    if !trimmed_url.starts_with("http://") && !trimmed_url.starts_with("https://") {
        return Err("只支援下載 http/https 圖片連結".into());
    }

    let base_dir = expand_tilde(&sync_dir);
    let images_dir = base_dir.join("images");
    fs::create_dir_all(&images_dir)
        .map_err(|e| format!("建立 images 資料夾失敗: {e}"))?;

    let mut map = read_image_map(&base_dir);
    if let Some(existing_rel) = map.get(trimmed_url).and_then(|v| v.as_str()) {
        let existing_path = base_dir.join(existing_rel);
        if existing_path.is_file() {
            return Ok(DownloadedImageResult {
                relative_path: existing_rel.to_string(),
                skipped: true,
            });
        }
    }

    let client = reqwest::Client::new();
    let resp = client
        .get(trimmed_url)
        .send()
        .await
        .map_err(|e| format!("下載圖片失敗: {e}"))?;

    if !resp.status().is_success() {
        return Err(format!("圖片下載回傳 HTTP {}", resp.status().as_u16()));
    }

    let content_type = resp
        .headers()
        .get("content-type")
        .and_then(|v| v.to_str().ok())
        .map(|s| s.to_string());
    let bytes = resp
        .bytes()
        .await
        .map_err(|e| format!("讀取圖片資料失敗: {e}"))?;

    let ext = guess_image_ext(trimmed_url, content_type.as_deref());
    let filename = build_safe_image_filename(trimmed_url, &ext);
    let rel_path = format!("images/{filename}");
    let target_path = images_dir.join(&filename);

    fs::write(&target_path, &bytes)
        .map_err(|e| format!("寫入本地圖片失敗: {e}"))?;

    map.insert(trimmed_url.to_string(), Value::String(rel_path.clone()));
    write_image_map(&base_dir, &map);

    Ok(DownloadedImageResult {
        relative_path: rel_path,
        skipped: false,
    })
}

#[tauri::command]
fn open_sync_dir(sync_dir: String) -> Result<(), String> {
    if sync_dir.trim().is_empty() {
        return Err("尚未設定本地同步資料夾".into());
    }
    let path = expand_tilde(&sync_dir);
    fs::create_dir_all(&path)
        .map_err(|e| format!("建立同步資料夾失敗: {e}"))?;

    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .arg(&path)
            .spawn()
            .map_err(|e| format!("開啟資料夾失敗: {e}"))?;
    }
    #[cfg(target_os = "windows")]
    {
        std::process::Command::new("explorer")
            .arg(&path)
            .spawn()
            .map_err(|e| format!("開啟資料夾失敗: {e}"))?;
    }
    #[cfg(target_os = "linux")]
    {
        std::process::Command::new("xdg-open")
            .arg(&path)
            .spawn()
            .map_err(|e| format!("開啟資料夾失敗: {e}"))?;
    }

    Ok(())
}

#[tauri::command]
async fn bear_request(
    subdomain: String,
    api_key: String,
    method: String,
    path: String,
    body: Option<String>,
) -> Result<BearHttpResponse, String> {
    let clean_sub = subdomain.trim().trim_matches('/');
    if clean_sub.is_empty() {
        return Err("Bear Blog subdomain is required".into());
    }
    if api_key.trim().is_empty() {
        return Err("Bear Blog API key is required".into());
    }

    let clean_path = path.trim_start_matches('/');
    let url = format!("https://bearblog.dev/{clean_sub}/api/v1/{clean_path}");

    let client = reqwest::Client::new();
    let http_method = method
        .to_uppercase()
        .parse::<reqwest::Method>()
        .map_err(|e| format!("Invalid HTTP method: {e}"))?;

    let mut req = client
        .request(http_method, &url)
        .header("Authorization", format!("Bearer {}", api_key.trim()));

    if let Some(payload) = body {
        req = req
            .header("Content-Type", "application/json")
            .body(payload);
    }

    let resp = req
        .send()
        .await
        .map_err(|e| format!("Network request failed: {e}"))?;

    let status = resp.status().as_u16();
    let retry_after = resp
        .headers()
        .get("retry-after")
        .and_then(|v| v.to_str().ok())
        .and_then(|s| s.trim().parse::<u64>().ok());
    let text = resp
        .text()
        .await
        .map_err(|e| format!("Failed to read response body: {e}"))?;

    Ok(BearHttpResponse {
        status,
        body: text,
        retry_after,
    })
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            load_config,
            save_config,
            get_default_sync_dir,
            list_local_posts,
            write_local_post,
            update_local_index,
            delete_local_post,
            download_image_to_local,
            open_bear_media_window,
            open_sync_dir,
            bear_request
        ])
        .run(tauri::generate_context!())
        .expect("error while running BearMark Tauri application");
}

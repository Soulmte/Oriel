//! Image-host uploads (GitHub repositories and Gitee repositories).
//!
//! The web client sends the already base64-encoded image and the user's local
//! provider configuration. Tokens are forwarded to the provider and are never
//! written by the service.

use std::time::{Duration, SystemTime, UNIX_EPOCH};

use axum::Json;
use base64::Engine;
use serde::Deserialize;
use serde_json::{json, Value};

use crate::{ApiResult, CoreError};

#[derive(Debug, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct UploadBody {
    pub provider: Option<String>,
    pub token: Option<String>,
    pub owner: Option<String>,
    pub repo: Option<String>,
    pub branch: Option<String>,
    pub path_prefix: Option<String>,
    pub cdn_base: Option<String>,
    pub filename: Option<String>,
    pub mime: Option<String>,
    pub content_base64: Option<String>,
}

struct Uploaded {
    url: String,
    path: String,
    provider: String,
}

fn bad(message: impl Into<String>) -> CoreError {
    CoreError::bad_request("IMAGEBED_ERROR", message)
}

fn encode_segment(value: &str) -> String {
    let mut out = String::with_capacity(value.len());
    for byte in value.as_bytes() {
        let safe = byte.is_ascii_alphanumeric() || matches!(*byte, b'-' | b'_' | b'.' | b'~');
        if safe {
            out.push(*byte as char);
        } else {
            out.push_str(&format!("%{byte:02X}"));
        }
    }
    out
}

fn encode_path(path: &str) -> String {
    path.split('/')
        .filter(|part| !part.is_empty())
        .map(encode_segment)
        .collect::<Vec<_>>()
        .join("/")
}

fn trim_slashes(value: &str) -> &str {
    value.trim().trim_matches('/')
}

fn safe_prefix(value: &str) -> String {
    value
        .replace('\\', "/")
        .split('/')
        .filter(|part| !part.is_empty() && *part != "." && *part != "..")
        .map(|part| {
            part.chars()
                .map(|ch| {
                    if matches!(ch, ':' | '*' | '?' | '"' | '<' | '>' | '|') || ch.is_control() {
                        '_'
                    } else {
                        ch
                    }
                })
                .collect::<String>()
        })
        .filter(|part| !part.is_empty())
        .collect::<Vec<_>>()
        .join("/")
}

fn safe_filename(value: &str, mime: &str) -> String {
    let raw = value.rsplit(['\\', '/']).next().unwrap_or(value).trim();
    let mut name: String = raw
        .chars()
        .map(|ch| {
            if matches!(ch, '\\' | '/' | ':' | '*' | '?' | '"' | '<' | '>' | '|')
                || ch.is_control()
            {
                '_'
            } else {
                ch
            }
        })
        .collect();
    name = name.trim_matches(['.', ' ']).to_string();
    if name.is_empty() {
        let extension = match mime {
            "image/jpeg" => "jpg",
            "image/gif" => "gif",
            "image/webp" => "webp",
            "image/svg+xml" => "svg",
            "image/avif" => "avif",
            _ => "png",
        };
        name = format!("image.{extension}");
    }
    name
}

fn timestamp() -> u128 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|value| value.as_millis())
        .unwrap_or(0)
}

fn provider_message(body: &str) -> String {
    let parsed: Option<Value> = serde_json::from_str(body).ok();
    if let Some(value) = parsed {
        for key in ["message", "error", "error_description", "detail"] {
            if let Some(text) = value.get(key).and_then(Value::as_str) {
                if !text.trim().is_empty() {
                    return text.trim().to_string();
                }
            }
        }
    }
    body.chars().take(300).collect::<String>().trim().to_string()
}

fn request_error(provider: &str, error: ureq::Error) -> CoreError {
    match error {
        ureq::Error::Status(code, response) => {
            let body = response.into_string().unwrap_or_default();
            let detail = provider_message(&body);
            if detail.is_empty() {
                bad(format!("{provider} 上传失败（HTTP {code}）"))
            } else {
                bad(format!("{provider} 上传失败（HTTP {code}）：{detail}"))
            }
        }
        ureq::Error::Transport(error) => {
            CoreError::internal(format!("{provider} 上传失败：{error}"))
        }
    }
}

fn public_url(
    provider: &str,
    owner: &str,
    repo: &str,
    branch: &str,
    path: &str,
    cdn_base: &str,
) -> String {
    let encoded = encode_path(path);
    let base = trim_slashes(cdn_base);
    if !base.is_empty() {
        return format!("{base}/{encoded}");
    }
    if provider == "gitee" {
        return format!(
            "https://gitee.com/{}/{}/raw/{}/{}",
            encode_segment(owner),
            encode_segment(repo),
            encode_segment(branch),
            encoded
        );
    }
    format!(
        "https://cdn.jsdelivr.net/gh/{}/{}@{}/{}",
        encode_segment(owner),
        encode_segment(repo),
        encode_segment(branch),
        encoded
    )
}

fn upload_sync(body: UploadBody) -> Result<Uploaded, CoreError> {
    let provider = body
        .provider
        .unwrap_or_default()
        .trim()
        .to_ascii_lowercase();
    if provider != "github" && provider != "gitee" {
        return Err(bad("只支持 GitHub 或 Gitee 图床"));
    }
    let token = body.token.unwrap_or_default().trim().to_string();
    let owner = body.owner.unwrap_or_default().trim().to_string();
    let repo = body.repo.unwrap_or_default().trim().to_string();
    if token.is_empty() || owner.is_empty() || repo.is_empty() {
        return Err(bad("请先填写 Token、用户名和仓库名"));
    }
    let branch = body
        .branch
        .unwrap_or_default()
        .trim()
        .to_string();
    let branch = if branch.is_empty() {
        if provider == "github" {
            "main".to_string()
        } else {
            "master".to_string()
        }
    } else {
        branch
    };
    let encoded = body.content_base64.unwrap_or_default();
    if encoded.trim().is_empty() {
        return Err(bad("图片内容为空"));
    }
    // Reject obvious garbage before sending it to the provider.
    base64::engine::general_purpose::STANDARD
        .decode(encoded.trim())
        .map_err(|_| bad("图片内容不是有效的 base64"))?;

    let prefix = safe_prefix(body.path_prefix.as_deref().unwrap_or("images"));
    let mime = body.mime.unwrap_or_default();
    let filename = safe_filename(body.filename.as_deref().unwrap_or(""), &mime);
    let unique = format!("{}-{filename}", timestamp());
    let path = if prefix.is_empty() {
        unique
    } else {
        format!("{prefix}/{unique}")
    };
    let cdn_base = body.cdn_base.unwrap_or_default();
    let api_path = encode_path(&path);

    if provider == "github" {
        let url = format!(
            "https://api.github.com/repos/{}/{}/contents/{}",
            encode_segment(&owner),
            encode_segment(&repo),
            api_path
        );
        let response = ureq::put(&url)
            .timeout(Duration::from_secs(30))
            .set("Authorization", &format!("Bearer {token}"))
            .set("Accept", "application/vnd.github+json")
            .set("User-Agent", "Oriel")
            .send_json(json!({
                "message": format!("Upload {filename} from Oriel"),
                "content": encoded.trim(),
                "branch": branch,
            }));
        response.map_err(|error| request_error("GitHub", error))?;
    } else {
        let url = format!(
            "https://gitee.com/api/v5/repos/{}/{}/contents/{}",
            encode_segment(&owner),
            encode_segment(&repo),
            api_path
        );
        let response = ureq::post(&url)
            .timeout(Duration::from_secs(30))
            .set("Accept", "application/json")
            .set("User-Agent", "Oriel")
            .send_json(json!({
                "access_token": token,
                "content": encoded.trim(),
                "message": format!("Upload {filename} from Oriel"),
                "branch": branch,
            }));
        response.map_err(|error| request_error("Gitee", error))?;
    }

    Ok(Uploaded {
        url: public_url(&provider, &owner, &repo, &branch, &path, &cdn_base),
        path,
        provider,
    })
}

pub async fn upload(Json(body): Json<UploadBody>) -> ApiResult<Json<Value>> {
    let uploaded = tokio::task::spawn_blocking(move || upload_sync(body))
        .await
        .map_err(|error| CoreError::internal(error.to_string()))??;
    Ok(Json(json!({
        "url": uploaded.url,
        "path": uploaded.path,
        "provider": uploaded.provider,
    })))
}

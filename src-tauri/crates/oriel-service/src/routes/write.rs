use super::blocking;
use axum::Json;
use serde::Deserialize;
use serde_json::{json, Value};

use oriel_core::{actions, clipboard, entry, fsops, paths};

use crate::tasks;
use crate::{ApiResult, CoreError};

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct MkdirBody {
    pub path: Option<String>,
    pub name: Option<String>,
}

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct NewFileBody {
    pub path: Option<String>,
    pub name: Option<String>,
    pub content: Option<String>,
}

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct NewOfficeBody {
    pub path: Option<String>,
    pub name: Option<String>,
    pub template: Option<String>,
}

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct RenameBody {
    pub path: Option<String>,
    pub new_name: Option<String>,
}

#[derive(Deserialize, Default)]
pub struct BatchItem {
    pub path: Option<String>,
    pub name: Option<String>,
}

#[derive(Deserialize, Default)]
pub struct BatchBody {
    pub items: Option<Vec<BatchItem>>,
}

#[derive(Deserialize, Default)]
pub struct PathsBody {
    pub paths: Option<Vec<String>>,
}

#[derive(Deserialize, Default)]
pub struct SourcesBody {
    pub sources: Option<Vec<String>>,
    pub target: Option<String>,
}

#[derive(Deserialize, Default)]
pub struct DeleteBody {
    pub paths: Option<Vec<String>>,
    pub permanent: Option<bool>,
}

#[derive(Deserialize, Default)]
pub struct ClipboardBody {
    pub paths: Option<Vec<String>>,
    pub cut: Option<bool>,
}

#[derive(Deserialize, Default)]
pub struct TransferBody {
    pub kind: Option<String>,
    pub sources: Option<Vec<String>>,
    pub target: Option<String>,
    pub policy: Option<String>,
}

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct OnePathBody {
    pub path: Option<String>,
    /// Optional handler id from `/fs/open-with/apps`.
    pub handler: Option<String>,
}

#[derive(Deserialize, Default)]
pub struct OpenWithQuery {
    pub path: Option<String>,
}

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct TerminalBody {
    pub path: Option<String>,
    /// powershell5 / powershell7 / cmd / cmd-admin
    pub shell: Option<String>,
}

#[derive(Deserialize, Default)]
pub struct ReadonlyBody {
    pub paths: Option<Vec<String>>,
    pub readonly: Option<bool>,
}

#[derive(Deserialize, Default)]
pub struct SendToBody {
    pub target: Option<String>,
    pub paths: Option<Vec<String>>,
}

fn require_path(value: Option<String>) -> ApiResult<String> {
    Ok(paths::normalize_path(value.as_deref())?)
}

pub async fn mkdir(Json(body): Json<MkdirBody>) -> ApiResult<Json<Value>> {
    let parent = require_path(body.path)?;
    let name = body.name.unwrap_or_default();
    let created = blocking(move || fsops::create_folder(&parent, &name)).await??;
    Ok(Json(json!({ "path": created })))
}

pub async fn new_file(Json(body): Json<NewFileBody>) -> ApiResult<Json<Value>> {
    let parent = require_path(body.path)?;
    let name = body.name.unwrap_or_default();
    let content = body.content.unwrap_or_default().into_bytes();
    let created = blocking(move || fsops::create_file(&parent, &name, &content)).await??;
    Ok(Json(json!({ "path": created })))
}

pub async fn new_office_file(Json(body): Json<NewOfficeBody>) -> ApiResult<Json<Value>> {
    let parent = require_path(body.path)?;
    let name = body.name.unwrap_or_default();
    let template = body.template.unwrap_or_else(|| "docx".to_string());
    let bytes = crate::ooxml::build(&template)
        .ok_or_else(|| CoreError::bad_request("INVALID_TEMPLATE", "不支持的模板类型"))?;
    let created = blocking(move || fsops::create_file(&parent, &name, &bytes)).await??;
    Ok(Json(json!({ "path": created })))
}

pub async fn rename(Json(body): Json<RenameBody>) -> ApiResult<Json<Value>> {
    let target = require_path(body.path)?;
    let new_name = body.new_name.unwrap_or_default();
    let renamed = blocking(move || fsops::rename_entry(&target, &new_name)).await??;
    Ok(Json(json!({ "path": renamed })))
}

pub async fn batch_rename(Json(body): Json<BatchBody>) -> ApiResult<Json<Value>> {
    let mut items: Vec<(String, String)> = Vec::new();
    for item in body.items.unwrap_or_default() {
        let path = require_path(item.path)?;
        items.push((path, item.name.unwrap_or_default()));
    }
    let moves = blocking(move || fsops::batch_rename(&items)).await??;
    let renamed: Vec<Value> = moves
        .into_iter()
        .map(|(from, to)| json!({ "from": from, "to": to }))
        .collect();
    Ok(Json(json!({ "renamed": renamed })))
}

fn normalize_list(values: Option<Vec<String>>) -> ApiResult<Vec<String>> {
    let list = values.unwrap_or_default();
    if list.is_empty() {
        return Err(CoreError::bad_request("INVALID_BODY", "缺少要操作的项目").into());
    }
    let mut out = Vec::with_capacity(list.len());
    for value in list {
        out.push(paths::normalize(&value)?);
    }
    Ok(out)
}

enum Operation {
    Copy,
    Move,
}

fn transfer_sources(
    sources: Vec<String>,
    target: String,
    operation: Operation,
) -> Result<Vec<String>, CoreError> {
    if entry::stat(&target)?.kind != "directory" {
        return Err(CoreError::bad_request("NOT_A_DIRECTORY", "目标不是文件夹"));
    }
    let mut paths = Vec::with_capacity(sources.len());
    for source in sources {
        entry::stat(&source)?;
        let name = paths::file_name_of(&source);
        let destination = paths::join(&target, &name);
        if paths::is_same_path(&source, &destination) {
            continue;
        }
        if paths::is_within(&source, &destination) {
            let action = match operation {
                Operation::Copy => "复制",
                Operation::Move => "移动",
            };
            return Err(CoreError::bad_request(
                "INVALID_TARGET",
                format!("不能将文件夹{action}到其自身内部"),
            ));
        }
        if entry::exists(&destination) {
            return Err(CoreError::new(409, "CONFLICT", format!("“{name}” 已存在")));
        }
        match operation {
            Operation::Copy => fsops::copy_tree(&source, &destination, &fsops::Free, &mut |_| {})?,
            Operation::Move => fsops::move_entry(&source, &destination, &fsops::Free, &mut |_| {})?,
        }
        paths.push(destination);
    }
    Ok(paths)
}

async fn transfer_now(body: SourcesBody, operation: Operation) -> ApiResult<Json<Value>> {
    let sources = normalize_list(body.sources)?;
    let target = require_path(body.target)?;
    let paths = blocking(move || transfer_sources(sources, target, operation)).await??;
    Ok(Json(json!({ "paths": paths })))
}

pub async fn copy(Json(body): Json<SourcesBody>) -> ApiResult<Json<Value>> {
    transfer_now(body, Operation::Copy).await
}

pub async fn move_entries(Json(body): Json<SourcesBody>) -> ApiResult<Json<Value>> {
    transfer_now(body, Operation::Move).await
}

pub async fn delete(Json(body): Json<DeleteBody>) -> ApiResult<Json<Value>> {
    let targets = normalize_list(body.paths)?;
    let permanent = body.permanent.unwrap_or(false);
    let count = blocking(move || -> Result<u32, CoreError> {
        if permanent {
            for target in &targets {
                fsops::remove_permanent(target)?;
            }
            Ok(targets.len() as u32)
        } else {
            fsops::delete_to_recycle(&targets)
        }
    })
    .await??;
    Ok(Json(json!({ "deleted": count, "permanent": permanent })))
}

pub async fn set_clipboard(Json(body): Json<ClipboardBody>) -> ApiResult<Json<Value>> {
    let targets = normalize_list(body.paths)?;
    let cut = body.cut.unwrap_or(false);
    let count = blocking(move || clipboard::write(&targets, cut)).await??;
    Ok(Json(json!({ "ok": true, "count": count })))
}

pub async fn read_clipboard() -> Json<Value> {
    let result = tokio::task::spawn_blocking(clipboard::read).await;
    match result {
        Ok(Ok((paths, cut))) => Json(json!({ "paths": paths, "cut": cut })),
        _ => Json(json!({ "paths": [], "cut": false })),
    }
}

pub async fn conflicts(Json(body): Json<SourcesBody>) -> ApiResult<Json<Value>> {
    let sources = normalize_list(body.sources)?;
    let target = require_path(body.target)?;
    let pairs = blocking(move || tasks::find_conflicts(&sources, &target)).await?;
    let conflicts: Vec<Value> = pairs
        .into_iter()
        .map(|(source, destination)| json!({ "source": source, "destination": destination }))
        .collect();
    Ok(Json(json!({ "conflicts": conflicts })))
}

pub async fn transfer(Json(body): Json<TransferBody>) -> ApiResult<Json<Value>> {
    let sources = normalize_list(body.sources)?;
    let target = require_path(body.target)?;
    let kind = body.kind.unwrap_or_else(|| "copy".to_string());
    let policy = body.policy.unwrap_or_else(|| "rename".to_string());
    let stat = entry::stat(&target)?;
    if stat.kind != "directory" {
        return Err(CoreError::bad_request("NOT_A_DIRECTORY", "目标必须是文件夹").into());
    }
    for source in &sources {
        entry::stat(source)?;
    }
    let task = blocking(move || tasks::create_transfer(&kind, sources, target, &policy)).await?;
    Ok(Json(json!(task)))
}

pub async fn task(axum::extract::Path(id): axum::extract::Path<String>) -> ApiResult<Json<Value>> {
    match tasks::get(&id) {
        Some(task) => Ok(Json(json!(task))),
        None => Err(CoreError::not_found("任务不存在").into()),
    }
}

pub async fn cancel_task(axum::extract::Path(id): axum::extract::Path<String>) -> Json<Value> {
    Json(json!({ "cancelled": tasks::cancel(&id) }))
}

pub async fn pause_task(axum::extract::Path(id): axum::extract::Path<String>) -> Json<Value> {
    Json(json!({ "paused": tasks::pause(&id) }))
}

pub async fn resume_task(axum::extract::Path(id): axum::extract::Path<String>) -> Json<Value> {
    Json(json!({ "resumed": tasks::resume(&id) }))
}

pub async fn retry_task(
    axum::extract::Path(id): axum::extract::Path<String>,
) -> ApiResult<Json<Value>> {
    match tasks::retry(&id) {
        Some(task) => Ok(Json(json!(task))),
        None => Err(CoreError::not_found("该任务没有可重试的请求").into()),
    }
}

pub async fn open(Json(body): Json<OnePathBody>) -> ApiResult<Json<Value>> {
    let raw = body.path.unwrap_or_default();
    // Release pages and changelogs are URLs; everything else must be a real
    // absolute path, which `normalize_path` enforces.
    let target = if raw.trim().starts_with("http://") || raw.trim().starts_with("https://") {
        raw.trim().to_string()
    } else {
        require_path(Some(raw))?
    };
    blocking(move || fsops::open_with_system(&target)).await??;
    Ok(Json(json!({ "ok": true })))
}

pub async fn reveal(Json(body): Json<OnePathBody>) -> ApiResult<Json<Value>> {
    let target = require_path(body.path)?;
    blocking(move || fsops::reveal_in_system(&target)).await??;
    Ok(Json(json!({ "ok": true })))
}

pub async fn terminal(Json(body): Json<TerminalBody>) -> ApiResult<Json<Value>> {
    let target = require_path(body.path)?;
    let shell = body
        .shell
        .filter(|value| !value.trim().is_empty())
        .unwrap_or_else(|| "powershell5".to_string());
    blocking(move || fsops::open_terminal(&target, &shell)).await??;
    Ok(Json(json!({ "ok": true })))
}

pub async fn create_shortcut(Json(body): Json<OnePathBody>) -> ApiResult<Json<Value>> {
    let target = require_path(body.path)?;
    let created = blocking(move || actions::create_shortcut(&target)).await??;
    Ok(Json(json!({ "path": created })))
}

pub async fn set_readonly(Json(body): Json<ReadonlyBody>) -> ApiResult<Json<Value>> {
    let targets = body.paths.unwrap_or_default();
    let readonly = body.readonly.unwrap_or(true);
    let changed = blocking(move || actions::set_readonly(&targets, readonly)).await??;
    Ok(Json(json!({ "changed": changed })))
}

pub async fn open_with_apps(
    axum::extract::Query(query): axum::extract::Query<OpenWithQuery>,
) -> ApiResult<Json<Value>> {
    let target = require_path(query.path)?;
    let apps = blocking(move || actions::open_with_apps(&target)).await??;
    Ok(Json(json!(apps)))
}

pub async fn open_with(Json(body): Json<OnePathBody>) -> ApiResult<Json<Value>> {
    let target = require_path(body.path)?;
    let handler = body.handler.unwrap_or_default();
    blocking(move || {
        if handler.trim().is_empty() {
            actions::open_with(&target)
        } else {
            actions::open_with_app(&target, &handler)
        }
    })
    .await??;
    Ok(Json(json!({ "ok": true })))
}

pub async fn share(Json(body): Json<OnePathBody>) -> ApiResult<Json<Value>> {
    let target = require_path(body.path)?;
    let verb = blocking(move || actions::share(&target)).await??;
    Ok(Json(json!({ "ok": true, "verb": verb })))
}

pub async fn send_to_items() -> ApiResult<Json<Value>> {
    Ok(Json(json!(actions::send_to_items())))
}

pub async fn send_to(Json(body): Json<SendToBody>) -> ApiResult<Json<Value>> {
    let target = require_path(body.target)?;
    let selected = body.paths.unwrap_or_default();
    blocking(move || actions::send_to(&target, &selected)).await??;
    Ok(Json(json!({ "ok": true })))
}

pub mod extra;
pub mod fs;
pub mod imagebed;
pub mod system;
pub mod write;

use crate::{ApiError, ApiResult, CoreError};

pub(super) async fn blocking<T: Send + 'static>(
    job: impl FnOnce() -> T + Send + 'static,
) -> ApiResult<T> {
    tokio::task::spawn_blocking(job)
        .await
        .map_err(|error| CoreError::internal(error.to_string()).into())
}

/// Anything the Rust service does not serve yet. The migration is tracked by
/// this code: when it is gone, every route lives here.
pub async fn not_migrated() -> ApiError {
    ApiError(CoreError::new(
        404,
        "NOT_FOUND",
        "该接口尚未迁移到本地 Rust 服务",
    ))
}

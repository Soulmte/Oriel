use std::time::Duration;

use oriel_core::fsops::Control;

use super::{register, Task};

/// Downloads an update asset into the temp folder as a tracked task, trying the
/// CDN, the Gitee mirror and GitHub in the order the caller supplied.
/// `install_update` only launches installers from this folder, so downloads
/// must land in it.
const UPDATE_DIR: &str = "oriel-updates";

pub fn create_download(urls: Vec<String>, name: String, expected_size: u64) -> Task {
    let directory = std::env::temp_dir().join(UPDATE_DIR);
    let _ = std::fs::create_dir_all(&directory);
    let target_path = directory.join(sanitize(&name));

    let (task, state) = register("download", 1, Some(name), None);

    std::thread::spawn(move || {
        state.start();
        let mut last_error = String::new();

        // Connect quickly, but allow a slow mirror to keep sending data. The
        // overall request timeout is deliberately absent: a fixed deadline used
        // to abort large installers on slow connections.
        let agent = ureq::AgentBuilder::new()
            .timeout_connect(Duration::from_secs(8))
            .timeout_read(Duration::from_secs(45))
            .build();

        for url in &urls {
            if state.checkpoint().is_err() {
                state.set(|task| task.status = "cancelled");
                return;
            }
            match agent.get(url).call() {
                Ok(response) => {
                    let total = response
                        .header("Content-Length")
                        .and_then(|value| value.parse::<u64>().ok())
                        .unwrap_or(0);
                    // A new mirror starts from zero, so reset the progress.
                    state.set(|task| {
                        task.bytes_total = total;
                        task.bytes_done = 0;
                    });

                    let mut file = match std::fs::File::create(&target_path) {
                        Ok(file) => file,
                        Err(error) => {
                            state.set(|task| {
                                task.status = "failed";
                                task.error = Some(error.to_string());
                            });
                            return;
                        }
                    };

                    let mut reader = response.into_reader();
                    let mut buffer = vec![0u8; 1024 * 1024];
                    loop {
                        if state.checkpoint().is_err() {
                            state.set(|task| task.status = "cancelled");
                            return;
                        }
                        let read = match std::io::Read::read(&mut reader, &mut buffer) {
                            Ok(read) => read,
                            Err(error) => {
                                last_error = error.to_string();
                                break;
                            }
                        };
                        if read == 0 {
                            let written = std::fs::metadata(&target_path)
                                .map(|meta| meta.len())
                                .unwrap_or(0);
                            // Proxies often answer a blocked download with an
                            // HTML error page; the size check rejects it and the
                            // next mirror gets a chance.
                            if expected_size > 0 && written != expected_size {
                                last_error =
                                    format!("下载的文件不完整（{written} / {expected_size} 字节）");
                                let _ = std::fs::remove_file(&target_path);
                                break;
                            }

                            let destination = target_path.to_string_lossy().to_string();
                            state.set(|task| {
                                task.status = "done";
                                task.done = 1;
                                task.current = None;
                                task.created.push(destination);
                            });
                            return;
                        }
                        if std::io::Write::write_all(&mut file, &buffer[..read]).is_err() {
                            last_error = "无法写入下载文件".to_string();
                            break;
                        }
                        state.add_bytes(read as u64);
                    }
                }
                Err(error) => last_error = error.to_string(),
            }
        }

        let _ = std::fs::remove_file(&target_path);
        state.set(|task| {
            task.status = "failed";
            task.current = None;
            task.error = Some(if last_error.is_empty() {
                "下载失败".to_string()
            } else {
                format!("下载失败：{last_error}")
            });
        });
    });

    task
}

fn sanitize(name: &str) -> String {
    let cleaned: String = name
        .chars()
        .map(|c| {
            if matches!(c, '\\' | '/' | ':' | '*' | '?' | '"' | '<' | '>' | '|') {
                '_'
            } else {
                c
            }
        })
        .collect();
    if cleaned.trim().is_empty() {
        "oriel-update.bin".to_string()
    } else {
        cleaned
    }
}

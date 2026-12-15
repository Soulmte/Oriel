//! Embedded service startup and readiness checks.
use std::net::{SocketAddr, TcpStream};
use std::sync::OnceLock;
use std::time::{Duration, Instant};

use tauri::AppHandle;

use crate::system::log;

pub(super) fn start(app: AppHandle) {
    std::thread::spawn(move || ensure_service(&app));
}

fn api_port() -> u16 {
    std::env::var("ORIEL_PORT")
        .ok()
        .and_then(|value| value.parse().ok())
        .unwrap_or(8787)
}

fn address(port: u16) -> SocketAddr {
    SocketAddr::from(([127, 0, 0, 1], port))
}

fn api_ready(port: u16) -> bool {
    TcpStream::connect_timeout(&address(port), Duration::from_millis(180)).is_ok()
}

/// Version reported by a live service on `port`, or `None` when the listener is
/// gone or is not answering our health endpoint.
///
/// A plain connect is not enough: right after an elevation restart the old
/// process can still hold the port for a moment, and a half-dead service would
/// leave every later request hanging.
fn health_version(port: u16) -> Option<String> {
    use std::io::{Read, Write};

    let mut stream = TcpStream::connect_timeout(&address(port), Duration::from_millis(400)).ok()?;
    let _ = stream.set_read_timeout(Some(Duration::from_millis(800)));
    let _ = stream.set_write_timeout(Some(Duration::from_millis(800)));
    stream
        .write_all(b"GET /api/health HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: close\r\n\r\n")
        .ok()?;

    let mut buffer = String::new();
    (&mut stream).take(4096).read_to_string(&mut buffer).ok()?;
    let start = buffer.find("\"version\"")?;
    let rest = &buffer[start + "\"version\"".len()..];
    let rest = rest.trim_start().strip_prefix(':')?.trim_start();
    let rest = rest.strip_prefix('"')?;
    Some(rest[..rest.find('"')?].to_string())
}

fn wait_for_port_to_free(port: u16, limit: Duration) {
    let deadline = Instant::now() + limit;
    while Instant::now() < deadline {
        if !api_ready(port) {
            return;
        }
        std::thread::sleep(Duration::from_millis(150));
    }
}

/// The HTTP service gets its own runtime instead of sharing Tauri's.
///
/// After an elevation relaunch Tauri's shared runtime can end up with a wedged
/// blocking pool: `spawn_blocking` then returns a handle that never resolves, so
/// every endpoint that touches the disk (listing, processes, cleanup, ACLs)
/// stays pending forever while `/api/health` still answers. Serving on a
/// dedicated runtime keeps the service isolated from that state.
fn service_runtime() -> &'static tokio::runtime::Runtime {
    static RUNTIME: OnceLock<tokio::runtime::Runtime> = OnceLock::new();
    RUNTIME.get_or_init(|| {
        tokio::runtime::Builder::new_multi_thread()
            .enable_all()
            .thread_name("oriel-service")
            .build()
            .expect("service runtime")
    })
}

/// A healthy pool answers a trivial blocking task at once. Logging a failure
/// points a future "every tool spins" report at the real cause.
fn probe_blocking_pool() {
    let ok = service_runtime().block_on(async {
        tokio::time::timeout(Duration::from_secs(3), tokio::task::spawn_blocking(|| ()))
            .await
            .is_ok()
    });
    if !ok {
        log("service blocking pool did not respond");
    }
}

/// Starts the embedded service unless a matching one already answers.
fn ensure_service(app: &AppHandle) {
    let port = api_port();
    let expected = app.package_info().version.to_string();

    if let Some(version) = health_version(port) {
        if version == expected {
            log("service already running");
            return;
        }
        log(&format!(
            "stale service {version} on {port}, waiting for it to exit"
        ));
        wait_for_port_to_free(port, Duration::from_secs(10));
    } else if api_ready(port) {
        // Something listens but does not answer `/api/health`: most likely the
        // previous instance finishing its shutdown.
        log(&format!("port {port} held by an unresponsive listener"));
        wait_for_port_to_free(port, Duration::from_secs(10));
    }

    for attempt in 1..=3 {
        // The updater reads its mirror settings from `option_env!` in
        // oriel-service; do not shadow them with runtime overrides here.
        let state = oriel_service::AppState::new(port, expected.clone());
        service_runtime().spawn(async move {
            if let Err(error) = oriel_service::serve(state, address(port)).await {
                log(&format!("service stopped: {error}"));
            }
        });

        // Wait briefly so the first paint already has a live service.
        let deadline = Instant::now() + Duration::from_secs(8);
        while Instant::now() < deadline {
            if health_version(port).as_deref() == Some(expected.as_str()) {
                log(&format!("service ready on {port} (attempt {attempt})"));
                probe_blocking_pool();
                return;
            }
            std::thread::sleep(Duration::from_millis(120));
        }

        log(&format!("service did not answer on attempt {attempt}"));
        wait_for_port_to_free(port, Duration::from_secs(3));
    }
}

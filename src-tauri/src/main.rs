// Hide the extra console window on Windows release builds.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod sidecar;

use std::sync::Arc;
use tauri::{Manager, RunEvent, State, WebviewWindow};

type Backend<'a> = State<'a, Arc<sidecar::Service>>;

#[tauri::command]
async fn wait_for_service(service: Backend<'_>) -> Result<(), String> {
    let service = service.inner().clone();
    tauri::async_runtime::spawn_blocking(move || service.wait().map(|_| ()))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn api_request(
    service: Backend<'_>,
    method: String,
    path: String,
    body: Option<String>,
) -> Result<sidecar::Reply, String> {
    let service = service.inner().clone();
    tauri::async_runtime::spawn_blocking(move || service.request(&method, &path, body))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
fn print_page(window: WebviewWindow) -> Result<(), String> {
    window.print().map_err(|e| e.to_string())
}

fn main() {
    tauri::Builder::default()
        // Must be first: a second launch focuses the open window instead of starting another service.
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.unminimize();
                let _ = window.set_focus();
            }
        }))
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![wait_for_service, api_request, print_page])
        .setup(|app| {
            let name = if cfg!(windows) { "yourtr-node.exe" } else { "yourtr-node" };
            let node = std::env::current_exe()?.with_file_name(name);
            // `simplified` removes the Windows `\\?\` prefix, which Node.js cannot open.
            let resources = app.path().resource_dir()?;
            let script = dunce::simplified(&resources).join("server").join("server.mjs");
            let data_dir = app.path().app_data_dir()?;
            app.manage(Arc::new(sidecar::Service::start(&node, &script, &data_dir)));
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while building YourTR")
        .run(|app, event| {
            if let RunEvent::Exit = event {
                if let Some(service) = app.try_state::<Arc<sidecar::Service>>() {
                    service.stop();
                }
            }
        });
}

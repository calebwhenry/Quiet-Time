//! The desktop shell around the Quiet Time web app.
//!
//! The app itself (every screen, Supabase sync, the assistant, recording) is the same code as the website,
//! bundled inside. This file adds only what a browser would otherwise provide:
//!   * `save_text`     – exports (backups, readable copies) through a native Save dialog
//!   * `open_external` – links to other websites open in the default browser
//!   * `keep_awake`    – the Mac doesn't fall asleep while a sermon is being recorded
//!   * updates         – on launch, a newer release on GitHub is offered and installed
use std::process::{Child, Command};
use std::sync::Mutex;

use tauri::{AppHandle, Manager, State};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};
use tauri_plugin_opener::OpenerExt;
use tauri_plugin_updater::UpdaterExt;

#[derive(Default)]
struct Awake(Mutex<Option<Child>>);

/// Save text the app produced (a backup or an export) where the user chooses. Returns false if cancelled.
#[tauri::command]
async fn save_text(app: AppHandle, name: String, text: String) -> Result<bool, String> {
    let picked = app.dialog().file().set_file_name(&name).blocking_save_file();
    let Some(path) = picked else { return Ok(false) };
    let path = path.into_path().map_err(|e| e.to_string())?;
    std::fs::write(&path, text).map_err(|e| e.to_string())?;
    Ok(true)
}

/// Open a web link in the default browser rather than inside the app.
#[tauri::command]
fn open_external(app: AppHandle, url: String) -> Result<(), String> {
    let ok = url.starts_with("https://") || url.starts_with("http://") || url.starts_with("mailto:");
    if !ok {
        return Err("Only web and mail links can be opened.".into());
    }
    app.opener().open_url(url, None::<&str>).map_err(|e| e.to_string())
}

/// While recording, hold off idle sleep (macOS `caffeinate`, tied to this app's process).
#[tauri::command]
fn keep_awake(on: bool, state: State<Awake>) {
    let mut guard = state.0.lock().unwrap();
    if let Some(mut child) = guard.take() {
        let _ = child.kill();
        let _ = child.wait();
    }
    if on {
        let pid = std::process::id().to_string();
        *guard = Command::new("/usr/bin/caffeinate").args(["-i", "-w", &pid]).spawn().ok();
    }
}

/// Offer a newer release, if there is one; install it and restart when the user agrees.
async fn check_for_update(app: AppHandle) -> tauri_plugin_updater::Result<()> {
    let Some(update) = app.updater()?.check().await? else { return Ok(()) };
    let install = app
        .dialog()
        .message(format!(
            "Quiet Time {} is ready. Install it now? The app will restart; everything you've written is kept.",
            update.version
        ))
        .title("Update available")
        .kind(MessageDialogKind::Info)
        .buttons(MessageDialogButtons::OkCancelCustom("Update".into(), "Later".into()))
        .blocking_show();
    if install {
        update.download_and_install(|_, _| {}, || {}).await?;
        app.restart();
    }
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(Awake::default())
        .invoke_handler(tauri::generate_handler![save_text, open_external, keep_awake])
        .setup(|app| {
            let handle = app.handle().clone();
            tauri::async_runtime::spawn(async move {
                if let Err(e) = check_for_update(handle).await {
                    eprintln!("update check: {e}");
                }
            });
            Ok(())
        })
        .on_window_event(|window, event| {
            // Closing the window ends any keep-awake.
            if let tauri::WindowEvent::Destroyed = event {
                if let Some(state) = window.app_handle().try_state::<Awake>() {
                    if let Some(mut child) = state.0.lock().unwrap().take() {
                        let _ = child.kill();
                    }
                }
            }
        })
        .run(tauri::generate_context!())
        .expect("error while running Quiet Time");
}

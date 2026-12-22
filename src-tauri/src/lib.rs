//! The desktop shell around the Quiet Time web app.
//!
//! The app itself (every screen, Supabase sync, the assistant, recording) is the same code as the website,
//! bundled inside. This file adds only what a browser would otherwise provide:
//!   * `save_text`     – exports (backups, readable copies) through a native Save dialog
//!   * `open_external` – links to other websites open in the default browser
//!   * `keep_awake`    – the Mac doesn't fall asleep while a sermon is being recorded
//!   * placement     – the window opens fitted to the screen and exactly centered in it
//!   * updates         – on launch, a newer release on GitHub is offered and installed
use std::process::{Child, Command};
use std::sync::Mutex;

use tauri::{AppHandle, Manager, PhysicalPosition, PhysicalSize, State, WebviewWindow};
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

/// The largest size up to `want` that leaves `gap` on every side of an area, and the offset that centers it there.
fn fit(area: (u32, u32), want: (u32, u32), gap: u32) -> ((u32, u32), (i32, i32)) {
    let side = |a: u32, w: u32| w.min(a.saturating_sub(2 * gap));
    let size = (side(area.0, want.0), side(area.1, want.1));
    (size, (((area.0 - size.0) / 2) as i32, ((area.1 - size.1) / 2) as i32))
}

/// Fit the window to the space between the menu bar and the Dock, and center it there. A fixed size was taller
/// than that space on a MacBook, so macOS pushed the window off center.
fn place(window: &WebviewWindow) -> tauri::Result<()> {
    let Some(monitor) = window.current_monitor()?.or(window.primary_monitor()?) else { return Ok(()) };
    let (area, scale) = (monitor.work_area(), monitor.scale_factor());
    let px = |n: f64| (n * scale).round() as u32;
    let (outer, inner) = (window.outer_size()?, window.inner_size()?);
    let (bar_w, bar_h) = (outer.width.saturating_sub(inner.width), outer.height.saturating_sub(inner.height));
    let (size, at) = fit((area.size.width, area.size.height), (px(1440.0) + bar_w, px(920.0) + bar_h), px(16.0));
    window.set_size(PhysicalSize::new(size.0.saturating_sub(bar_w), size.1.saturating_sub(bar_h)))?;
    window.set_position(PhysicalPosition::new(area.position.x + at.0, area.position.y + at.1))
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
            if let Some(window) = app.get_webview_window("main") {
                // Shown only once it's in place, so it never jumps. A failure here must not keep it hidden.
                if let Err(e) = place(&window) {
                    eprintln!("window placement: {e}");
                }
                window.show()?;
                let _ = window.set_focus();
            }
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

#[cfg(test)]
mod tests {
    use super::fit;

    #[test]
    fn margins_are_equal_on_every_screen() {
        // Usable areas in pixels: 13-inch Air, 14-inch Pro, 16-inch Pro, a 27-inch display, a small screen.
        for area in [(2940, 1664), (3024, 1724), (3456, 2044), (2560, 1337), (1280, 650)] {
            let (size, at) = fit(area, (2880, 1896), 32);
            assert!(size.0 + 64 <= area.0 && size.1 + 64 <= area.1);
            assert!((area.0 as i32 - size.0 as i32 - 2 * at.0).abs() <= 1);
            assert!((area.1 as i32 - size.1 as i32 - 2 * at.1).abs() <= 1);
        }
        assert_eq!(fit((5120, 2700), (2880, 1896), 32), ((2880, 1896), (1120, 402)));
    }
}

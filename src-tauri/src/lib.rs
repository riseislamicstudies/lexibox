mod db;

use std::io::{Read, Write};
use std::sync::Mutex;
use tauri::Manager;
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_fs::{FilePath, FsExt, OpenOptions};

/* ------------------------------------------------------------------ saving files */

fn write_once(app: &tauri::AppHandle, target: &FilePath, bytes: &[u8], mode: u8) -> Result<(), String> {
    let mut opts = OpenOptions::new();
    match mode {
        0 => { opts.read(false).write(true).truncate(true).create(true); }
        1 => { opts.read(false).write(true).create(true); }
        _ => { opts.read(true).write(true).truncate(true).create(true); }
    }
    let mut file = app.fs().open(target.clone(), opts).map_err(|e| e.to_string())?;
    file.write_all(bytes).map_err(|e| e.to_string())?;
    file.flush().map_err(|e| e.to_string())?;
    let _ = file.sync_all(); // some Android providers do not support this; the check below decides
    Ok(())
}

fn size_on_disk(app: &tauri::AppHandle, target: &FilePath) -> Result<usize, String> {
    let mut opts = OpenOptions::new();
    opts.read(true);
    let mut file = app.fs().open(target.clone(), opts).map_err(|e| e.to_string())?;
    let mut buf = Vec::new();
    file.read_to_end(&mut buf).map_err(|e| e.to_string())?;
    Ok(buf.len())
}

/// Asks where to save (the system "Save as" screen), writes the text, then reads the file back to make
/// sure it is not empty (some Android folders silently keep a 0-byte file with the first way of
/// opening it, so other ways are tried). Returns false when the user cancels.
#[tauri::command]
async fn save_text_file(app: tauri::AppHandle, file_name: String, text: String) -> Result<bool, String> {
    let Some(target) = app.dialog().file().set_file_name(file_name).blocking_save_file() else {
        return Ok(false);
    };
    let bytes = text.as_bytes();
    let mut last_error = String::from("the saved file is empty");
    for mode in 0..3u8 {
        match write_once(&app, &target, bytes, mode) {
            Ok(()) => match size_on_disk(&app, &target) {
                Ok(n) if n == bytes.len() => return Ok(true),
                Ok(n) => last_error = format!("the saved file has {} of {} bytes", n, bytes.len()),
                Err(e) => last_error = e,
            },
            Err(e) => last_error = e,
        }
    }
    Err(format!("Could not save the file ({}). Try another folder.", last_error))
}

/* ------------------------------------------------------------------ app */

#[tauri::command]
fn open_external(url: String) -> Result<(), String> {
    // Only web addresses; the payment page opens in the normal browser.
    if !(url.starts_with("https://") || url.starts_with("http://")) || url.contains(char::is_whitespace) {
        return Err("Not a web address".into());
    }
    #[cfg(target_os = "windows")]
    let r = {
        use std::os::windows::process::CommandExt;
        // rundll32 avoids cmd.exe, so characters like & in the address are not interpreted by a shell
        std::process::Command::new("rundll32").args(["url.dll,FileProtocolHandler", &url]).creation_flags(0x0800_0000).spawn()
    };
    #[cfg(target_os = "macos")]
    let r = std::process::Command::new("open").arg(&url).spawn();
    #[cfg(not(any(target_os = "windows", target_os = "macos")))]
    let r = std::process::Command::new("xdg-open").arg(&url).spawn();
    r.map(|_| ()).map_err(|e| e.to_string())
}

#[tauri::command]
fn exit_app(app: tauri::AppHandle) {
    app.exit(0);
}

/* ------------------------------------------------------------------ notebook database */

struct Db(Mutex<rusqlite::Connection>);

fn lock<'a>(s: &'a tauri::State<'_, Db>) -> Result<std::sync::MutexGuard<'a, rusqlite::Connection>, String> {
    s.0.lock().map_err(|_| "database is busy".to_string())
}
fn err(e: rusqlite::Error) -> String { e.to_string() }

#[tauri::command]
fn db_get(s: tauri::State<'_, Db>, collection: String, key: String) -> Result<Option<String>, String> {
    db::get(&*lock(&s)?, &collection, &key).map_err(err)
}
#[tauri::command]
fn db_get_all(s: tauri::State<'_, Db>, collection: String) -> Result<Vec<(String, String)>, String> {
    db::get_all(&*lock(&s)?, &collection).map_err(err)
}
#[tauri::command]
fn db_put(s: tauri::State<'_, Db>, collection: String, key: String, value: String) -> Result<(), String> {
    db::put(&*lock(&s)?, &collection, &key, &value).map_err(err)
}
#[tauri::command]
fn db_put_many(s: tauri::State<'_, Db>, collection: String, items: Vec<(String, String)>) -> Result<(), String> {
    db::put_many(&mut *lock(&s)?, &collection, &items).map_err(err)
}
#[tauri::command]
fn db_delete(s: tauri::State<'_, Db>, collection: String, key: String) -> Result<(), String> {
    db::delete(&*lock(&s)?, &collection, &key).map_err(err)
}
#[tauri::command]
fn db_clear(s: tauri::State<'_, Db>, collection: String) -> Result<(), String> {
    db::clear(&*lock(&s)?, &collection).map_err(err)
}

/* ------------------------------------------------------------------ quick lookup bar (desktop) */

#[cfg(desktop)]
const BAR_WIDTH: f64 = 480.0;

/// Shows the small always-on-top lookup window (creating it the first time), or hides it when it is
/// already in front. The bar is the same web app opened with the label "bar".
#[cfg(desktop)]
fn toggle_bar(app: &tauri::AppHandle) {
    use tauri::{WebviewUrl, WebviewWindowBuilder};
    if let Some(w) = app.get_webview_window("bar") {
        if w.is_visible().unwrap_or(false) && w.is_focused().unwrap_or(false) {
            let _ = w.hide();
        } else {
            let _ = w.show();
            let _ = w.unminimize();
            let _ = w.set_focus();
        }
        return;
    }
    let built = WebviewWindowBuilder::new(app, "bar", WebviewUrl::App("index.html".into()))
        .title("LexiBox quick lookup")
        .inner_size(BAR_WIDTH, 96.0)
        .min_inner_size(300.0, 60.0)
        .decorations(false)
        .transparent(true)
        .shadow(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .focused(true)
        .build();
    // Upper part of the screen, centred, like a launcher.
    if let Ok(w) = built {
        if let Ok(Some(m)) = w.current_monitor() {
            let sf = m.scale_factor();
            let x = m.position().x as f64 + (m.size().width as f64 - BAR_WIDTH * sf) / 2.0;
            let y = m.position().y as f64 + m.size().height as f64 * 0.18;
            let _ = w.set_position(tauri::PhysicalPosition::new(x as i32, y as i32));
        }
    }
}

/// The bar is as tall as its content: just the search pill, or the pill with suggestions or a result.
#[cfg(desktop)]
#[tauri::command]
fn bar_resize(app: tauri::AppHandle, height: f64) {
    if let Some(w) = app.get_webview_window("bar") {
        let sf = w.scale_factor().unwrap_or(1.0);
        let width = w.inner_size().map(|s| s.width as f64 / sf).unwrap_or(BAR_WIDTH);
        let _ = w.set_size(tauri::LogicalSize::new(width, height.clamp(60.0, 700.0)));
    }
}
#[cfg(not(desktop))]
#[tauri::command]
fn bar_resize(_height: f64) {}

#[cfg(desktop)]
#[tauri::command]
fn bar_toggle(app: tauri::AppHandle) { toggle_bar(&app); }
#[cfg(not(desktop))]
#[tauri::command]
fn bar_toggle() {}

#[cfg(desktop)]
#[tauri::command]
fn bar_hide(app: tauri::AppHandle) {
    if let Some(w) = app.get_webview_window("bar") { let _ = w.hide(); }
}
#[cfg(not(desktop))]
#[tauri::command]
fn bar_hide() {}

/// Keeps the bar above other windows (pinned) or lets it sink behind them.
#[cfg(desktop)]
#[tauri::command]
fn bar_pin(app: tauri::AppHandle, pinned: bool) {
    if let Some(w) = app.get_webview_window("bar") { let _ = w.set_always_on_top(pinned); }
}
#[cfg(not(desktop))]
#[tauri::command]
fn bar_pin(_pinned: bool) {}

/// Brings the main window to the front (from the bar).
#[cfg(desktop)]
#[tauri::command]
fn show_main(app: tauri::AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.show();
        let _ = w.unminimize();
        let _ = w.set_focus();
    }
}
#[cfg(not(desktop))]
#[tauri::command]
fn show_main() {}

/// The text on the clipboard: copy a word anywhere, press the shortcut, and the bar looks it up.
#[cfg(desktop)]
#[tauri::command]
fn clipboard_text(app: tauri::AppHandle) -> Result<String, String> {
    use tauri_plugin_clipboard_manager::ClipboardExt;
    app.clipboard().read_text().map_err(|e| e.to_string())
}
#[cfg(not(desktop))]
#[tauri::command]
fn clipboard_text() -> Result<String, String> { Err("not available".into()) }

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init());
    #[cfg(desktop)]
    let builder = builder
        .plugin(tauri_plugin_clipboard_manager::init())
        // Closing the main window ends the app, including the bar.
        .on_window_event(|window, event| {
            if window.label() == "main" {
                if let tauri::WindowEvent::CloseRequested { .. } = event { window.app_handle().exit(0); }
            }
        });
    builder
        .setup(|app| {
            #[cfg(desktop)]
            {
                use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};
                // Ctrl+Alt+Space opens or hides the quick lookup bar from anywhere in Windows.
                let sc = Shortcut::new(Some(Modifiers::CONTROL | Modifiers::ALT), Code::Space);
                app.handle().plugin(
                    tauri_plugin_global_shortcut::Builder::new()
                        .with_handler(move |app, shortcut, event| {
                            if shortcut == &sc && event.state() == ShortcutState::Pressed { toggle_bar(app); }
                        })
                        .build(),
                )?;
                let _ = app.global_shortcut().register(sc);   // another program may own it; the bar button still works
            }
            let dir = app.path().app_data_dir()?;
            std::fs::create_dir_all(&dir)?;
            let conn = db::open(&dir.join("lexibox.db"))?;
            app.manage(Db(Mutex::new(conn)));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            save_text_file, exit_app, open_external, bar_toggle, bar_hide, bar_pin, bar_resize, show_main, clipboard_text, db_get, db_get_all, db_put, db_put_many, db_delete, db_clear
        ])
        .run(tauri::generate_context!())
        .expect("error while running LexiBox");
}

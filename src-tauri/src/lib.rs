use std::io::Write;
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_fs::{FsExt, OpenOptions};

/// Asks the user where to save a text file (the system "Save as" screen) and writes it there.
/// Returns false when the user cancels. Works on Windows paths and on Android content:// addresses.
#[tauri::command]
async fn save_text_file(app: tauri::AppHandle, file_name: String, text: String) -> Result<bool, String> {
    let Some(target) = app.dialog().file().set_file_name(file_name).blocking_save_file() else {
        return Ok(false);
    };
    let mut opts = OpenOptions::new();
    opts.read(false).write(true).truncate(true).create(true);
    let mut file = app.fs().open(target, opts).map_err(|e| e.to_string())?;
    file.write_all(text.as_bytes()).map_err(|e| e.to_string())?;
    file.flush().map_err(|e| e.to_string())?;
    Ok(true)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .invoke_handler(tauri::generate_handler![save_text_file])
        .run(tauri::generate_context!())
        .expect("error while running LexiBox");
}

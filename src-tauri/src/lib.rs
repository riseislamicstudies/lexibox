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

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .setup(|app| {
            let dir = app.path().app_data_dir()?;
            std::fs::create_dir_all(&dir)?;
            let conn = db::open(&dir.join("lexibox.db"))?;
            app.manage(Db(Mutex::new(conn)));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            save_text_file, exit_app, db_get, db_get_all, db_put, db_put_many, db_delete, db_clear
        ])
        .run(tauri::generate_context!())
        .expect("error while running LexiBox");
}

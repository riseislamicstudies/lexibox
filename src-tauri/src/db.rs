//! The notebook database: one SQLite file with a single table of JSON records.
//! Collections: "entries" (key = card id) and "kv" (settings and small values). The web app does the
//! JSON; this file only stores text. Large binary data (dictionary files) stays in the web layer.

use rusqlite::{params, Connection, OptionalExtension};

pub fn open(path: &std::path::Path) -> rusqlite::Result<Connection> {
    let conn = Connection::open(path)?;
    conn.pragma_update(None, "journal_mode", "WAL")?;
    conn.pragma_update(None, "synchronous", "NORMAL")?;
    init(&conn)?;
    Ok(conn)
}

pub fn init(conn: &Connection) -> rusqlite::Result<()> {
    conn.execute_batch(
        "CREATE TABLE IF NOT EXISTS records (
            collection TEXT NOT NULL,
            key TEXT NOT NULL,
            value TEXT NOT NULL,
            PRIMARY KEY (collection, key)
        ) WITHOUT ROWID;",
    )
}

pub fn get(conn: &Connection, collection: &str, key: &str) -> rusqlite::Result<Option<String>> {
    conn.query_row(
        "SELECT value FROM records WHERE collection = ?1 AND key = ?2",
        params![collection, key],
        |r| r.get(0),
    )
    .optional()
}

pub fn get_all(conn: &Connection, collection: &str) -> rusqlite::Result<Vec<(String, String)>> {
    let mut stmt = conn.prepare("SELECT key, value FROM records WHERE collection = ?1 ORDER BY key")?;
    let rows = stmt.query_map(params![collection], |r| Ok((r.get(0)?, r.get(1)?)))?;
    rows.collect()
}

pub fn put(conn: &Connection, collection: &str, key: &str, value: &str) -> rusqlite::Result<()> {
    conn.execute(
        "INSERT INTO records (collection, key, value) VALUES (?1, ?2, ?3)
         ON CONFLICT(collection, key) DO UPDATE SET value = excluded.value",
        params![collection, key, value],
    )?;
    Ok(())
}

/// All or nothing.
pub fn put_many(conn: &mut Connection, collection: &str, items: &[(String, String)]) -> rusqlite::Result<()> {
    let tx = conn.transaction()?;
    for (k, v) in items {
        put(&tx, collection, k, v)?;
    }
    tx.commit()
}

pub fn delete(conn: &Connection, collection: &str, key: &str) -> rusqlite::Result<()> {
    conn.execute("DELETE FROM records WHERE collection = ?1 AND key = ?2", params![collection, key])?;
    Ok(())
}

pub fn clear(conn: &Connection, collection: &str) -> rusqlite::Result<()> {
    conn.execute("DELETE FROM records WHERE collection = ?1", params![collection])?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn mem() -> Connection {
        let c = Connection::open_in_memory().unwrap();
        init(&c).unwrap();
        c
    }

    #[test]
    fn put_get_replace_delete() {
        let c = mem();
        assert_eq!(get(&c, "entries", "a").unwrap(), None);
        put(&c, "entries", "a", "{\"w\":1}").unwrap();
        put(&c, "entries", "a", "{\"w\":2}").unwrap();
        assert_eq!(get(&c, "entries", "a").unwrap().as_deref(), Some("{\"w\":2}"));
        delete(&c, "entries", "a").unwrap();
        assert_eq!(get(&c, "entries", "a").unwrap(), None);
    }

    #[test]
    fn collections_are_separate_and_clear_only_clears_one() {
        let c = mem();
        put(&c, "entries", "x", "1").unwrap();
        put(&c, "kv", "x", "2").unwrap();
        clear(&c, "entries").unwrap();
        assert!(get_all(&c, "entries").unwrap().is_empty());
        assert_eq!(get_all(&c, "kv").unwrap(), vec![("x".to_string(), "2".to_string())]);
    }

    #[test]
    fn put_many_is_all_or_nothing_and_keeps_unicode() {
        let mut c = mem();
        put_many(&mut c, "entries", &[("b".into(), "دو".into()), ("a".into(), "یک".into())]).unwrap();
        let all = get_all(&c, "entries").unwrap();
        assert_eq!(all, vec![("a".to_string(), "یک".to_string()), ("b".to_string(), "دو".to_string())]);
    }

    #[test]
    fn data_survives_reopening_the_file() {
        let dir = std::env::temp_dir().join(format!("lexibox-db-test-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("t.db");
        {
            let c = open(&path).unwrap();
            put(&c, "kv", "settings", "{\"a\":1}").unwrap();
        }
        let c = open(&path).unwrap();
        assert_eq!(get(&c, "kv", "settings").unwrap().as_deref(), Some("{\"a\":1}"));
        std::fs::remove_dir_all(&dir).ok();
    }
}

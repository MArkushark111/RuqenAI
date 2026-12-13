use crate::{err, Result};
use rusqlite::{params, Connection};
use serde_json::{json, Value};
use std::sync::Mutex;
use tauri::{AppHandle, Manager, State};

pub struct Store(pub Mutex<Connection>);
pub fn open(app: &AppHandle) -> std::result::Result<Store, Box<dyn std::error::Error>> {
    let dir = app.path().app_local_data_dir()?;
    std::fs::create_dir_all(&dir)?;
    let db = Connection::open(dir.join("studio.sqlite3"))?;
    db.execute_batch("PRAGMA journal_mode=WAL;
 CREATE TABLE IF NOT EXISTS chats(id TEXT PRIMARY KEY, title TEXT NOT NULL, folder TEXT NOT NULL, updated INTEGER NOT NULL, pinned INTEGER DEFAULT 0, archived INTEGER DEFAULT 0, body TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS prefs(id INTEGER PRIMARY KEY CHECK(id=1), body TEXT NOT NULL);")?;
    Ok(Store(Mutex::new(db)))
}

#[tauri::command]
pub fn library(db: State<Store>) -> Result<Value> {
    let db = db.0.lock().map_err(err)?;
    let mut stmt=db.prepare("SELECT id,title,folder,updated,pinned,archived FROM chats ORDER BY pinned DESC,updated DESC").map_err(err)?;
    let chats = stmt
        .query_map([], |r| {
            Ok(json!({
              "id":r.get::<_,String>(0)?,
              "title":r.get::<_,String>(1)?,
              "folder":r.get::<_,String>(2)?,
              "updated":r.get::<_,i64>(3)?,
              "pinned":r.get::<_,bool>(4)?,
              "archived":r.get::<_,bool>(5)?
            }))
        })
        .map_err(err)?
        .collect::<rusqlite::Result<Vec<_>>>()
        .map_err(err)?;
    let prefs: String = db
        .query_row(
            "SELECT COALESCE((SELECT body FROM prefs WHERE id=1),'{}')",
            [],
            |r| r.get(0),
        )
        .map_err(err)?;
    Ok(json!({"chats":chats,"prefs":serde_json::from_str::<Value>(&prefs).map_err(err)?}))
}
#[tauri::command]
pub fn history(db: State<Store>, id: String) -> Result<Value> {
    let raw: String =
        db.0.lock()
            .map_err(err)?
            .query_row("SELECT body FROM chats WHERE id=?", [id], |r| r.get(0))
            .map_err(err)?;
    serde_json::from_str(&raw).map_err(err)
}
#[tauri::command]
pub fn save(db: State<Store>, chat: Value, messages: Option<Vec<Value>>) -> Result<()> {
    let db = db.0.lock().map_err(err)?;
    let id = chat["id"].as_str().ok_or("Missing chat ID")?;
    let body = messages.map(|v| Value::Array(v).to_string());
    db.execute("INSERT INTO chats(id,title,folder,updated,pinned,archived,body) VALUES(?1,?2,?3,?4,?5,?6,coalesce(?7,'[]')) ON CONFLICT(id) DO UPDATE SET title=?2,folder=?3,updated=?4,pinned=?5,archived=?6,body=coalesce(?7,chats.body)",
 params![id,chat["title"].as_str(),chat["folder"].as_str(),chat["updated"].as_i64(),chat["pinned"].as_bool().unwrap_or(false),chat["archived"].as_bool().unwrap_or(false),body]).map_err(err)?;
    Ok(())
}
#[tauri::command]
pub fn remove_chat(db: State<Store>, id: String) -> Result<()> {
    db.0.lock()
        .map_err(err)?
        .execute("DELETE FROM chats WHERE id=?", [id])
        .map_err(err)?;
    Ok(())
}
#[tauri::command]
pub fn preferences(db: State<Store>, prefs: Value) -> Result<()> {
    db.0.lock()
        .map_err(err)?
        .execute(
            "INSERT OR REPLACE INTO prefs VALUES(1,?)",
            [prefs.to_string()],
        )
        .map_err(err)?;
    Ok(())
}

#[tauri::command]
pub async fn import_chats(app: AppHandle, db: State<'_, Store>) -> Result<usize> {
    let dir = app
        .path()
        .home_dir()
        .map_err(err)?
        .join(".ruqenai/sessions");
    let mut conn = db.0.lock().map_err(err)?;
    let tx = conn.transaction().map_err(err)?;
    let mut count = 0;
    for entry in std::fs::read_dir(dir).map_err(err)?.flatten() {
        let path = entry.path();
        if path.extension().and_then(|v| v.to_str()) != Some("json")
            || !entry.file_type().is_ok_and(|t| t.is_file())
        {
            continue;
        }
        let Ok(bytes) = std::fs::read(&path) else {
            continue;
        };
        let Ok(v) = serde_json::from_slice::<Value>(&bytes) else {
            continue;
        };
        let Some(msgs) = v["messages"].as_array() else {
            continue;
        };
        let body: Vec<_> = msgs
            .iter()
            .filter(|m| matches!(m["role"].as_str(), Some("assistant" | "user")))
            .map(|m| {
                json!({
                  "role":m["role"], "text":m["content"].as_str().unwrap_or_default(),
                  "model":m["turnInfo"]["model"], "ms":m["durationMs"],
                  "tokens":m["usage"]["totalTokens"], "error":m["error"],
                  "thought":m["reasoningContent"]
                })
            })
            .collect();
        if body.is_empty() {
            continue;
        }
        count+=tx.execute("INSERT OR IGNORE INTO chats(id,title,folder,updated,archived,body) VALUES(?,?,?,?,?,?)",
 params![format!("legacy-{}",entry.file_name().to_string_lossy()),v["name"].as_str().unwrap_or("Imported chat"),v["workspace"].as_str().unwrap_or(""),v["updatedAt"].as_i64().unwrap_or_default(),v["hidden"].as_bool().unwrap_or(false),Value::Array(body).to_string()]).map_err(err)?;
    }
    tx.commit().map_err(err)?;
    Ok(count)
}

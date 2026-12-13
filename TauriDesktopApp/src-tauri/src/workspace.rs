use crate::{err, Result, Runs};
use serde_json::{json, Value};
use std::fs;
use std::path::{Component, Path};
use tauri::ipc::Channel;

fn spec(name: &str, description: &str, properties: Value, required: &[&str]) -> Value {
    json!({"type":"function","function":{"name":name,"description":description,"parameters":{"type":"object","properties":properties,"required":required}}})
}
pub fn interactive() -> Vec<Value> {
    vec![
 spec("ask_question","Ask one necessary question and wait for an answer. The user can also type a custom answer.",json!({"question":{"type":"string"},"choices":{"type":"array","minItems":2,"maxItems":5,"items":{"type":"string"}}}),&["question","choices"]),
 spec("update_plan","Replace the visible checklist for this turn. Update it as work progresses.",json!({"tasks":{"type":"array","maxItems":15,"items":{"type":"object","properties":{"title":{"type":"string"},"status":{"type":"string","enum":["pending","in_progress","completed"]}},"required":["title","status"]}}}),&["tasks"])
 ]
}
fn search(root: &Path, query: &str, names: bool) -> Result<String> {
    let mut queue = vec![root.to_path_buf()];
    let mut hits = Vec::new();
    let mut count = 0;
    let mut bytes = 0;
    while let Some(dir) = queue.pop() {
        for e in fs::read_dir(dir).map_err(err)?.flatten() {
            count += 1;
            if count > 10000 || hits.len() >= 100 || bytes > 16 * 1024 * 1024 {
                hits.push("Results truncated.".to_string());
                return Ok(hits.join("\n"));
            }
            let name = e.file_name().to_string_lossy().to_string();
            if name.starts_with('.')
                || matches!(name.as_str(), "target" | "node_modules" | "dist" | "build")
            {
                continue;
            }
            let Ok(kind) = e.file_type() else { continue };
            if kind.is_symlink() {
                continue;
            }
            let Ok(file) = e.path().canonicalize() else {
                continue;
            };
            let Ok(rel) = file.strip_prefix(root) else {
                continue;
            };
            if kind.is_dir() {
                queue.push(file);
                continue;
            }
            if !kind.is_file() {
                continue;
            }
            if names {
                if name.to_lowercase().contains(&query.to_lowercase()) {
                    hits.push(rel.display().to_string())
                }
            } else if let Ok(text) = read(&file) {
                bytes += text.len();
                for (i, line) in text.lines().enumerate() {
                    if line.contains(query) {
                        hits.push(format!(
                            "{}:{} {}",
                            rel.display(),
                            i + 1,
                            line.chars().take(240).collect::<String>()
                        ));
                        if hits.len() >= 100 {
                            break;
                        }
                    }
                }
            }
        }
    }
    Ok(if hits.is_empty() {
        "No matches.".into()
    } else {
        hits.join("\n")
    })
}
pub fn tools(write: bool) -> Vec<Value> {
    let mut tools = vec![];
    for (name, description) in [
        ("list", "List items in a project directory. Use . for root."),
        ("read", "Read a UTF-8 project file."),
        (
            "write",
            "Create or replace one UTF-8 file with the full content.",
        ),
    ] {
        if name == "write" && !write {
            continue;
        }
        let mut args = json!({"type":"object","properties":{"path":{"type":"string","description":"Relative project path"}},"required":["path"]});
        if name == "write" {
            args["properties"]["content"] = json!({"type":"string"});
            args["required"] = json!(["path", "content"]);
        }
        tools.push(json!({"type":"function","function":{"name":name,"description":description,"parameters":args}}));
    }
    for (name,desc) in [("find_files","Find filenames by case-insensitive fragment under a project directory"),("search_files","Search UTF-8 project files under a directory for literal text. Returns paths and line numbers.")]{
 tools.push(spec(name,desc,json!({"query":{"type":"string"},"path":{"type":"string","description":"Directory relative to project, defaults to ."}}),&["query"]));
 }
    if write {
        tools.push(spec("edit_file","Replace one exact unique text fragment in an existing file",json!({"path":{"type":"string"},"old_text":{"type":"string"},"new_text":{"type":"string"}}),&["path","old_text","new_text"]))
    }
    tools.push(spec(
        "attach_file",
        "Attach an existing project file to the final reply for download. Up to 8 MB.",
        json!({"path":{"type":"string"}}),
        &["path"],
    ));
    tools
}
fn checked(root: &Path, rel: &str, write: bool) -> Result<std::path::PathBuf> {
    if rel.is_empty()
        || rel.contains([':', '\n', '\r'])
        || Path::new(rel)
            .components()
            .any(|c| !matches!(c, Component::Normal(_) | Component::CurDir))
    {
        return Err("Use a relative project path".into());
    }
    let root = root.canonicalize().map_err(err)?;
    let file = root.join(rel);
    let dest = if write && !file.exists() {
        let parent = file
            .parent()
            .ok_or("Missing parent")?
            .canonicalize()
            .map_err(err)?;
        parent.join(file.file_name().ok_or("Missing filename")?)
    } else {
        file.canonicalize().map_err(err)?
    };
    if !dest.starts_with(&root) {
        return Err("Outside project".into());
    }
    Ok(dest)
}
fn read(path: &Path) -> Result<String> {
    let attr = fs::metadata(path).map_err(err)?;
    if !attr.is_file() || attr.len() > 128 * 1024 {
        return Err("Requires a text file under 128 KB.".into());
    }
    fs::read_to_string(path).map_err(err)
}
#[derive(Clone, Copy, Default, serde::Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Permission {
    #[default]
    Ask,
    Auto,
    Full,
}

impl Permission {
    fn review(self, op: &str, path: &Path) -> bool {
        match self {
            Self::Ask => true,
            Self::Full => false,
            Self::Auto => {
                if op == "list" {
                    return false;
                }
                let name = path
                    .file_name()
                    .unwrap_or_default()
                    .to_string_lossy()
                    .to_lowercase();
                let sensitive = path
                    .components()
                    .any(|c| c.as_os_str().to_string_lossy().starts_with('.'))
                    || [
                        "secret",
                        "credential",
                        "password",
                        "token",
                        "private",
                        "id_rsa",
                        "id_ed25519",
                        "config",
                    ]
                    .iter()
                    .any(|part| name.contains(part));
                let ext = path
                    .extension()
                    .unwrap_or_default()
                    .to_string_lossy()
                    .to_lowercase();
                sensitive
                    || if op == "write" {
                        path.exists() || !matches!(ext.as_str(), "txt" | "md" | "rst")
                    } else {
                        matches!(ext.as_str(), "pem" | "key" | "pfx" | "env" | "p12" | "kdbx")
                    }
            }
        }
    }
}
pub async fn run(
    runs: &Runs,
    id: &str,
    out: &Channel<Value>,
    folder: &str,
    can_write: bool,
    call: &Value,
) -> Result<String> {
    let op = call["function"]["name"].as_str().unwrap_or("");
    let args: Value = serde_json::from_str(
        call["function"]["arguments"]
            .as_str()
            .ok_or("Missing arguments")?,
    )
    .map_err(err)?;
    if op == "ask_question" {
        let question = args["question"].as_str().unwrap_or("").trim();
        let choices: Vec<String> = serde_json::from_value(args["choices"].clone()).map_err(err)?;
        let choices: Vec<_> = choices.iter().map(|x| x.trim()).collect();
        if question.is_empty()
            || question.chars().count() > 300
            || !(2..=5).contains(&choices.len())
            || choices
                .iter()
                .enumerate()
                .any(|(i, x)| x.is_empty() || x.chars().count() > 100 || choices[..i].contains(x))
        {
            return Err("Use a short question and 2–5 distinct choices".into());
        }
        let (tx, rx) = tokio::sync::oneshot::channel();
        runs.answers.lock().unwrap().insert(id.into(), tx);
        out.send(json!({"question":{"question":question,"choices":choices}}))
            .map_err(err)?;
        let answer = rx.await.map_err(err)?;
        out.send(
            json!({"exchange":format!("{} · {}",question,answer.as_deref().unwrap_or("Skipped"))}),
        )
        .map_err(err)?;
        return Ok(json!({"answer":answer,"skipped":answer.is_none()}).to_string());
    }
    if op == "update_plan" {
        let tasks = args["tasks"].as_array().ok_or("Missing tasks")?;
        if tasks.len() > 15
            || tasks.iter().any(|t| {
                !matches!(
                    t["status"].as_str(),
                    Some("pending" | "in_progress" | "completed")
                ) || t["title"]
                    .as_str()
                    .is_none_or(|x| x.trim().is_empty() || x.len() > 500)
            })
        {
            return Err("Invalid task list".into());
        }
        out.send(json!({"tasks":tasks})).map_err(err)?;
        return Ok("Plan updated".into());
    }
    let write = matches!(op, "write" | "edit_file");
    let searching = matches!(op, "find_files" | "search_files");
    if folder.is_empty()
        || !(matches!(op, "list" | "read" | "attach_file") || searching || write && can_write)
    {
        return Err("Operation unavailable".into());
    }
    let rel = args["path"]
        .as_str()
        .or(searching.then_some("."))
        .ok_or("Missing path")?;
    let query = args["query"].as_str().unwrap_or("");
    if searching && query.is_empty() {
        return Err("Missing query".into());
    }

    let dest = checked(Path::new(folder), rel, write)?;
    let before = if write && dest.exists() {
        Some(read(&dest)?)
    } else {
        None
    };
    let edited;
    let content = if op == "edit_file" {
        let source = before.as_ref().ok_or("File missing")?;
        let old = args["old_text"].as_str().ok_or("Missing old_text")?;
        if old.is_empty() || source.matches(old).count() != 1 {
            return Err("Provide one unique nonempty match".into());
        }
        edited = source.replacen(old, args["new_text"].as_str().ok_or("Missing new_text")?, 1);
        edited.as_str()
    } else if write {
        args["content"].as_str().ok_or("Missing file contents")?
    } else {
        ""
    };
    let permission = runs
        .permissions
        .lock()
        .unwrap()
        .get(id)
        .copied()
        .unwrap_or_default();
    if (op == "search_files" && !matches!(permission, Permission::Full))
        || permission.review(
            if write { "write" } else { op },
            dest.strip_prefix(Path::new(folder).canonicalize().map_err(err)?)
                .map_err(err)?,
        )
    {
        let (tx, rx) = tokio::sync::oneshot::channel();
        runs.approvals.lock().unwrap().insert(id.to_owned(), tx);
        out.send(
        json!({"review":{"op":if write{"write"}else{op},"query":query,"path":rel,"folder":folder,"before":before,"content":content}}),
    )
    .map_err(err)?;
        if !rx.await.unwrap_or(false) {
            return Err("User denied the operation. Do not retry it.".into());
        }
    }
    if checked(Path::new(folder), rel, write)? != dest {
        return Err("Project path changed".into());
    }
    match op {
        "list" => Ok(fs::read_dir(dest)
            .map_err(err)?
            .flatten()
            .take(250)
            .map(|e| e.file_name().to_string_lossy().to_string())
            .collect::<Vec<_>>()
            .join("\n")),
        "attach_file" => {
            use base64::Engine;
            use std::io::Read;
            let mut data = Vec::new();
            fs::File::open(&dest)
                .map_err(err)?
                .take(8388609)
                .read_to_end(&mut data)
                .map_err(err)?;
            if data.len() > 8388608 {
                return Err("File exceeds 8 MB".into());
            }
            let mime = match dest
                .extension()
                .and_then(|v| v.to_str())
                .unwrap_or("")
                .to_lowercase()
                .as_str()
            {
                "png" => "image/png",
                "jpg" | "jpeg" => "image/jpeg",
                "webp" => "image/webp",
                "gif" => "image/gif",
                _ => "application/octet-stream",
            };
            out.send(json!({"delivery":{"name":dest.file_name().unwrap_or_default().to_string_lossy(),"mime":mime,"data":base64::engine::general_purpose::STANDARD.encode(data)}})).map_err(err)?;
            Ok("Attached to the user's reply".into())
        }
        "read" => read(&dest),
        "find_files" | "search_files" => {
            let q = query.to_string();
            let names = op == "find_files";
            tokio::task::spawn_blocking(move || search(&dest, &q, names))
                .await
                .map_err(err)?
        }
        "write" | "edit_file" => {
            if before.is_some() {
                if Some(read(&dest)?) != before {
                    return Err("File changed during review".into());
                }
                // Replace atomically so a failed write cannot truncate the user's file.
                let mut temp =
                    tempfile::NamedTempFile::new_in(dest.parent().ok_or("Missing directory")?)
                        .map_err(err)?;
                std::io::Write::write_all(&mut temp, content.as_bytes()).map_err(err)?;
                temp.as_file().sync_all().map_err(err)?;
                temp.persist(&dest).map_err(err)?;
            } else {
                use std::io::Write;
                fs::File::create_new(dest)
                    .map_err(err)?
                    .write_all(content.as_bytes())
                    .map_err(err)?
            }
            let _ =
                out.send(json!({"change":{"path":rel,"op":op,"before":before,"content":content}}));
            Ok("Saved file".into())
        }
        _ => Err("Unknown operation".into()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[tokio::test(flavor = "current_thread")]
    async fn permissions() {
        let dir = tempfile::tempdir().unwrap();
        let folder = dir.path().to_str().unwrap();
        let runs = Runs::default();
        let ch = Channel::new(|_| Ok(()));
        let call = json!({"function":{"name":"write","arguments":json!({"path":"main.rs","content":"ok"}).to_string()}});
        runs.permissions
            .lock()
            .unwrap()
            .insert("id".into(), Permission::Full);
        assert!(run(&runs, "id", &ch, folder, false, &call).await.is_err());
        run(&runs, "id", &ch, folder, true, &call).await.unwrap();
        assert_eq!(read(&dir.path().join("main.rs")).unwrap(), "ok");
        assert!(Permission::Auto.review("read", Path::new(".env")));
        assert!(Permission::Auto.review("write", Path::new("main.rs")));
        assert!(!Permission::Auto.review("read", Path::new("src/main.rs")));
        assert!(!Permission::Auto.review("list", Path::new(".")));
    }
    #[test]
    fn scoped_files() {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path();
        fs::write(root.join("a.txt"), "original").unwrap();
        assert_eq!(
            read(&checked(root, "a.txt", false).unwrap()).unwrap(),
            "original"
        );
        assert!(checked(root, "../outside", true).is_err());
        assert!(checked(root, "new.txt", true).is_ok());
        assert!(checked(root, "C:/forbidden", true).is_err());
        assert_eq!(tools(false).len(), 5);
    }

    #[tokio::test(flavor = "current_thread")]
    async fn review_required_for_writes() {
        let temp = tempfile::tempdir().unwrap();
        let folder = temp.path().to_str().unwrap();
        let target = temp.path().join("notes.txt");
        fs::write(&target, "before").unwrap();
        let runs = std::sync::Arc::new(Runs::default());
        let call = json!({"function":{"name":"write","arguments":json!({"path":"notes.txt","content":"after"}).to_string()}});
        for allow in [false, true] {
            let state = runs.clone();
            let channel = Channel::new(move |_| {
                if let Some(tx) = state.approvals.lock().unwrap().remove("one") {
                    tx.send(allow).unwrap();
                }
                Ok(())
            });
            assert!(run(&runs, "one", &channel, folder, false, &call)
                .await
                .is_err());
            assert_eq!(
                run(&runs, "one", &channel, folder, true, &call)
                    .await
                    .is_ok(),
                allow
            );
            assert_eq!(
                read(&target).unwrap(),
                if allow { "after" } else { "before" }
            );
        }
    }
}

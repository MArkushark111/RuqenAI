use crate::{err, Result, Runs};
use serde_json::{json, Value};
use std::{collections::HashMap, process::Stdio, time::Duration};
use tauri::ipc::Channel;
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};

#[derive(serde::Serialize, serde::Deserialize)]
pub struct Server {
    pub name: String,
    kind: String,
    address: String,
    args: Vec<String>,
    vars: HashMap<String, String>,
    cwd: String,
}
fn entry(name: &str) -> Result<keyring::Entry> {
    if name.is_empty()
        || name.len() > 60
        || !name
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || "_-.".contains(c))
    {
        return Err("Use letters, numbers, dots, dashes or underscores for the server name".into());
    }
    keyring::Entry::new("ai.ruqen.studio.mcp", name).map_err(err)
}
#[tauri::command]
pub fn mcp_get(name: String) -> Result<Server> {
    serde_json::from_str(&entry(&name)?.get_password().map_err(err)?).map_err(err)
}
#[tauri::command]
pub fn mcp_save(name: String, server: Option<Server>) -> Result<()> {
    let key = entry(&name)?;
    if let Some(s) = server {
        if s.name != name || s.address.trim().is_empty() {
            return Err("Enter the server address or command".into());
        }
        if s.kind == "http" {
            let u = reqwest::Url::parse(&s.address).map_err(err)?;
            if !(u.scheme() == "https"
                || u.scheme() == "http"
                    && matches!(u.host_str(), Some("localhost" | "127.0.0.1" | "[::1]")))
            {
                return Err("Use HTTPS or local HTTP".into());
            }
        }
        key.set_password(&serde_json::to_string(&s).map_err(err)?)
            .map_err(err)
    } else {
        key.delete_credential().map_err(err)
    }
}
fn result(v: Value) -> Result<Value> {
    if let Some(error) = v.get("error") {
        return Err(error.to_string());
    }
    v.get("result")
        .cloned()
        .ok_or("Missing MCP response".into())
}
async fn rpc(s: Server, method: &str, params: Value) -> Result<Value> {
    let mut messages = [
        json!({"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-03-26","capabilities":{},"clientInfo":{"name":"RuqenAI","version":"0.1.0"}}}),
        json!({"jsonrpc":"2.0","method":"notifications/initialized"}),
        json!({"jsonrpc":"2.0","id":2,"method":method,"params":params}),
    ];
    let mut value = Value::Null;
    if s.kind == "http" {
        let client = reqwest::Client::builder()
            .redirect(reqwest::redirect::Policy::none())
            .build()
            .map_err(err)?;
        let mut session = None;
        for m in &mut messages {
            let mut req = client
                .post(&s.address)
                .header("Accept", "application/json, text/event-stream");
            for (k, v) in &s.vars {
                req = req.header(k, v)
            }
            if let Some(ref id) = session {
                req = req.header("Mcp-Session-Id", id)
            }
            let mut response = req
                .json(m)
                .send()
                .await
                .map_err(err)?
                .error_for_status()
                .map_err(err)?;
            if let Some(id) = response.headers().get("Mcp-Session-Id") {
                session = Some(id.clone())
            }
            if m.get("id").is_none() {
                continue;
            }
            let mut bytes = Vec::new();
            value = loop {
                let b = response
                    .chunk()
                    .await
                    .map_err(err)?
                    .ok_or("No matching MCP response")?;
                bytes.extend_from_slice(&b);
                if bytes.len() > 2000000 {
                    return Err("MCP response too large".into());
                }
                if let Ok(v) = serde_json::from_slice::<Value>(&bytes) {
                    break result(v)?;
                }
                if let Some(v) = String::from_utf8_lossy(&bytes)
                    .lines()
                    .filter_map(|line| {
                        serde_json::from_str::<Value>(line.strip_prefix("data:")?).ok()
                    })
                    .find(|v| v["id"] == m["id"])
                {
                    break result(v)?;
                }
            };
        }
    } else {
        let mut cmd = tokio::process::Command::new(&s.address);
        #[cfg(windows)]
        cmd.creation_flags(0x08000000);
        if !s.cwd.is_empty() {
            cmd.current_dir(&s.cwd);
        }
        cmd.env_clear();
        for k in [
            "PATH",
            "SystemRoot",
            "USERPROFILE",
            "APPDATA",
            "LOCALAPPDATA",
            "TEMP",
            "TMP",
            "HOME",
            "PATHEXT",
            "ComSpec",
        ] {
            if let Ok(v) = std::env::var(k) {
                cmd.env(k, v);
            }
        }
        let mut child = cmd
            .args(s.args)
            .envs(s.vars)
            .kill_on_drop(true)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .spawn()
            .map_err(err)?;
        let mut input = child.stdin.take().ok_or("Missing stdin")?;
        let mut lines = BufReader::new(child.stdout.take().ok_or("Missing stdout")?).lines();
        for m in messages {
            input
                .write_all(format!("{m}\n").as_bytes())
                .await
                .map_err(err)?;
            if m.get("id").is_none() {
                continue;
            }
            loop {
                let line = lines
                    .next_line()
                    .await
                    .map_err(err)?
                    .ok_or("Server closed stdout")?;
                if let Ok(v) = serde_json::from_str::<Value>(&line) {
                    if v["id"] == m["id"] {
                        value = result(v)?;
                        break;
                    }
                }
            }
        }
    }
    Ok(value)
}
#[tauri::command]
pub async fn mcp_test(name: String) -> Result<Value> {
    tokio::time::timeout(
        Duration::from_secs(25),
        rpc(mcp_get(name)?, "tools/list", json!({})),
    )
    .await
    .map_err(err)?
}
pub async fn invoke(
    runs: &Runs,
    id: &str,
    out: &Channel<Value>,
    args: Value,
    names: &[String],
) -> Result<String> {
    let name = args["server"].as_str().ok_or("Missing server")?;
    if !names.iter().any(|n| n == name) {
        return Err("Server disabled".into());
    }
    let config = mcp_get(name.into())?;
    let tool = args["tool"].as_str().unwrap_or("");
    let (tx, rx) = tokio::sync::oneshot::channel();
    runs.approvals.lock().unwrap().insert(id.into(), tx);
    out.send(json!({"review":{"op":"mcp","path":format!("{name} / {tool}"),"folder":name,"content":args.to_string()}})).map_err(err)?;
    if !rx.await.unwrap_or(false) {
        return Err("Denied".into());
    }
    let (method, params) = if tool.is_empty() {
        ("tools/list", json!({}))
    } else {
        (
            "tools/call",
            json!({"name":tool,"arguments":args.get("arguments").cloned().unwrap_or(json!({}))}),
        )
    };
    let result = tokio::time::timeout(Duration::from_secs(90), rpc(config, method, params))
        .await
        .map_err(err)??;
    Ok(result.to_string().chars().take(32000).collect())
}

#[cfg(test)]
mod tests {
    use super::*;
    fn fixture(kind: &str, address: String) -> Server {
        Server {
            name: "fixture".into(),
            kind: kind.into(),
            address,
            args: vec![],
            vars: HashMap::new(),
            cwd: String::new(),
        }
    }
    #[tokio::test]
    async fn local_stdio() {
        let mut s = fixture("stdio", "node".into());
        s.args=vec!["-e".into(),r#"require('readline').createInterface({input:process.stdin}).on('line',l=>{const m=JSON.parse(l);if(m.id) console.log(JSON.stringify({id:m.id,result:{method:m.method}}))})"#.into()];
        let v = tokio::time::timeout(Duration::from_secs(8), rpc(s, "tools/call", json!({})))
            .await
            .unwrap()
            .unwrap();
        assert_eq!(v["method"], "tools/call");
    }
    #[tokio::test]
    async fn local_http() {
        use std::io::{BufRead, Write};
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let s = fixture("http", format!("http://{}", listener.local_addr().unwrap()));
        let thread = std::thread::spawn(move || {
            for id in [1, 0, 2] {
                let (mut socket, _) = listener.accept().unwrap();
                let mut reader = std::io::BufReader::new(&socket);
                let mut headers = String::new();
                loop {
                    let mut line = String::new();
                    reader.read_line(&mut line).unwrap();
                    if line.trim().is_empty() {
                        break;
                    }
                    headers.push_str(&line);
                }
                if id != 1 {
                    assert!(headers.to_lowercase().contains("mcp-session-id: demo"))
                }
                let data = format!("data: {}\n\n", json!({"id":id,"result":{"ok":true}}));
                write!(socket,"HTTP/1.1 200 OK\r\nConnection: close\r\nMcp-Session-Id: demo\r\nContent-Type: text/event-stream\r\nContent-Length: {}\r\n\r\n{}",data.len(),data).unwrap();
            }
        });
        assert_eq!(rpc(s, "tools/list", json!({})).await.unwrap()["ok"], true);
        thread.join().unwrap()
    }
}

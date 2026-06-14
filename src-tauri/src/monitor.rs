use std::sync::{Arc, Mutex};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::fs::{self, File};
use std::io::{Read, Seek, SeekFrom};
use std::process::Command;
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter};
use serde_json::json;

use crate::config::load_config;
use crate::notifier::send_notification;

const AG_DIR: &str = "/Users/croodslee/.gemini/antigravity";

#[derive(serde::Serialize, serde::Deserialize, Clone, Debug)]
pub struct ToolCall {
    pub name: String,
    pub args: Option<serde_json::Value>,
}

#[derive(serde::Serialize, serde::Deserialize, Clone, Debug)]
pub struct LogLine {
    pub step_index: usize,
    pub source: String,
    pub r#type: String,
    pub status: Option<String>,
    pub tool_calls: Option<Vec<ToolCall>>,
    pub content: Option<String>,
}

pub struct MonitorState {
    pub active_convo_id: Option<String>,
    pub last_size: u64,
    pub pending_steps: HashMap<usize, tokio::sync::oneshot::Sender<()>>,
    pub db_pending_steps: HashMap<String, tokio::sync::oneshot::Sender<()>>,
}

pub fn log_msg(app_handle: &AppHandle, message: &str, level: &str) {
    let now = local_time_string();
    let formatted = format!("[{}] [{}] {}", now, level.to_uppercase(), message);
    println!("{}", formatted);

    // Emit event to Front End
    let event_data = json!({
        "type": "log",
        "message": message.to_string(),
        "timestamp": epoch_ms(),
        "data": {
            "level": level.to_string()
        }
    });
    let _ = app_handle.emit("ui-event", event_data);
}

fn local_time_string() -> String {
    // Lightweight timestamp helper using standard library
    if let Ok(duration) = SystemTime::now().duration_since(UNIX_EPOCH) {
        let secs = duration.as_secs();
        // Just return a simplified format
        let hour = (secs / 3600 % 24 + 8) % 24; // Simple +8 Timezone offset
        let minute = secs / 60 % 60;
        let second = secs % 60;
        return format!("{:02}:{:02}:{:02}", hour, minute, second);
    }
    "00:00:00".to_string()
}

fn epoch_ms() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_millis() as u64
}

fn get_active_session_id(state: &Arc<Mutex<MonitorState>>) -> String {
    let s = state.lock().unwrap();
    s.active_convo_id.clone().unwrap_or_else(|| "未知会话".to_string())
}

pub fn start_monitor(app_handle: AppHandle) -> Arc<Mutex<MonitorState>> {
    let state = Arc::new(Mutex::new(MonitorState {
        active_convo_id: None,
        last_size: 0,
        pending_steps: HashMap::new(),
        db_pending_steps: HashMap::new(),
    }));

    let state_clone = state.clone();
    let app_clone = app_handle.clone();
    
    // Background conversation scanner & transcript stream watcher loop
    tauri::async_runtime::spawn(async move {
        loop {
            scan_and_switch_convo(&state_clone, &app_clone);
            check_log_file_updates(&state_clone, &app_clone);
            tokio::time::sleep(Duration::from_millis(500)).await;
        }
    });

    let state_db = state.clone();
    let app_db = app_handle.clone();
    
    // Background SQLite DB polling loop
    tauri::async_runtime::spawn(async move {
        loop {
            check_db_status(&state_db, &app_db);
            tokio::time::sleep(Duration::from_millis(500)).await;
        }
    });

    state
}

fn scan_and_switch_convo(state: &Arc<Mutex<MonitorState>>, app_handle: &AppHandle) {
    let conv_dir = Path::new(AG_DIR).join("conversations");
    if !conv_dir.exists() {
        return;
    }
    if let Ok(entries) = fs::read_dir(conv_dir) {
        let mut files = Vec::new();
        for entry in entries.flatten() {
            let name = entry.file_name().to_string_lossy().into_owned();
            if name.ends_with(".pb") || name.ends_with(".db") {
                let path = entry.path();
                if let Ok(metadata) = path.metadata() {
                    if let Ok(modified) = metadata.modified() {
                        let id = name.trim_end_matches(".pb").trim_end_matches(".db").to_string();
                        files.push((id, modified));
                    }
                }
            }
        }
        
        files.sort_by(|a, b| b.1.cmp(&a.1));

        if !files.is_empty() {
            let latest_id = files[0].0.clone();
            let mut s = state.lock().unwrap();
            if s.active_convo_id.as_ref() != Some(&latest_id) {
                let old = s.active_convo_id.replace(latest_id.clone());
                log_msg(
                    app_handle,
                    &format!("Detected session change: {:?} -> {}", old, latest_id),
                    "info",
                );
                s.last_size = 0;
                s.pending_steps.clear();
            }
        }
    }
}

fn check_log_file_updates(state: &Arc<Mutex<MonitorState>>, app_handle: &AppHandle) {
    let active_id = {
        let s = state.lock().unwrap();
        s.active_convo_id.clone()
    };
    let active_id = match active_id {
        Some(id) => id,
        None => return,
    };

    let log_file = Path::new(AG_DIR)
        .join("brain")
        .join(&active_id)
        .join(".system_generated")
        .join("logs")
        .join("transcript.jsonl");

    if !log_file.exists() {
        return;
    }

    if let Ok(metadata) = log_file.metadata() {
        let new_size = metadata.len();
        let mut s = state.lock().unwrap();
        let last_size = s.last_size;

        if new_size < last_size {
            s.last_size = 0;
        }

        if new_size > last_size {
            if let Ok(mut file) = File::open(&log_file) {
                if file.seek(SeekFrom::Start(last_size)).is_ok() {
                    let mut buffer = String::new();
                    if file.read_to_string(&mut buffer).is_ok() {
                        for line in buffer.lines() {
                            if !line.trim().is_empty() {
                                process_log_line(line, state, app_handle);
                            }
                        }
                    }
                }
            }
            s.last_size = new_size;
        }
    }
}

fn process_log_line(line_text: &str, state: &Arc<Mutex<MonitorState>>, app_handle: &AppHandle) {
    if let Ok(log) = serde_json::from_str::<LogLine>(line_text) {
        log_msg(
            app_handle,
            &format!("Log entry parsed: Step {}, Type: {}", log.step_index, log.r#type),
            "debug",
        );

        if log.r#type == "PLANNER_RESPONSE" && log.tool_calls.is_some() {
            let tool_calls = log.tool_calls.as_ref().unwrap();
            if !tool_calls.is_empty() {
                let step_index = log.step_index;
                
                {
                    let mut s = state.lock().unwrap();
                    if let Some(tx) = s.pending_steps.remove(&step_index) {
                        let _ = tx.send(());
                    }
                }

                let mut requires_confirmation = false;
                for call in tool_calls {
                    if call.name == "run_command" {
                        if let Some(ref args) = call.args {
                            if let Some(cmd_val) = args.get("CommandLine") {
                                if let Some(cmd) = cmd_val.as_str() {
                                    let clean_cmd = cmd.replace('\'', "").replace('"', "").trim().to_string();
                                    if !clean_cmd.starts_with("npm run ") && clean_cmd != "echo" && clean_cmd != "date" {
                                        requires_confirmation = true;
                                        break;
                                    }
                                }
                            }
                        }
                    } else if call.name == "ask_permission" || call.name == "ask_question" {
                        requires_confirmation = true;
                        break;
                    }
                }

                if requires_confirmation {
                    let config = load_config();
                    let delay_ms = config.delay_ms;
                    log_msg(
                        app_handle,
                        &format!("Step {} contains tools requiring confirmation. Setting {}ms delay detector.", step_index, delay_ms),
                        "info",
                    );

                    let (tx, rx) = tokio::sync::oneshot::channel::<()>();
                    {
                        let mut s = state.lock().unwrap();
                        s.pending_steps.insert(step_index, tx);
                    }

                    let app_clone = app_handle.clone();
                    let log_clone = log.clone();
                    let state_clone = state.clone();

                    tauri::async_runtime::spawn(async move {
                        tokio::select! {
                            _ = tokio::time::sleep(Duration::from_millis(delay_ms)) => {
                                {
                                    let mut s = state_clone.lock().unwrap();
                                    s.pending_steps.remove(&step_index);
                                }
                                trigger_push(&log_clone, &state_clone, &app_clone).await;
                            }
                            _ = rx => {}
                        }
                    });
                }
            }
        } else if log.r#type != "PLANNER_RESPONSE" {
            let step_index = log.step_index;
            let mut s = state.lock().unwrap();
            let mut to_cancel = Vec::new();
            for (&idx, _) in s.pending_steps.iter() {
                if idx <= step_index {
                    to_cancel.push(idx);
                }
            }
            for idx in to_cancel {
                if let Some(tx) = s.pending_steps.remove(&idx) {
                    log_msg(
                        app_handle,
                        &format!("Step {} execution completed (detected at Step {} with type {}). Cancelling push.", idx, step_index, log.r#type),
                        "info",
                    );
                    let _ = tx.send(());
                }
            }
        }
    }
}

fn check_db_status(state: &Arc<Mutex<MonitorState>>, app_handle: &AppHandle) {
    let conv_dir = Path::new(AG_DIR).join("conversations");
    if !conv_dir.exists() {
        return;
    }
    
    if let Ok(entries) = fs::read_dir(conv_dir) {
        for entry in entries.flatten() {
            let name = entry.file_name().to_string_lossy().into_owned();
            if name.ends_with(".db") {
                let db_file = entry.path();
                if let Ok(metadata) = db_file.metadata() {
                    if let Ok(modified) = metadata.modified() {
                        if let Ok(duration) = SystemTime::now().duration_since(modified) {
                            if duration.as_secs() < 2 * 3600 {
                                let convo_id = name.trim_end_matches(".db").to_string();
                                check_single_db_status(&convo_id, &db_file.to_string_lossy(), state, app_handle);
                            }
                        }
                    }
                }
            }
        }
    }
}

fn check_single_db_status(convo_id: &str, db_path: &str, state: &Arc<Mutex<MonitorState>>, app_handle: &AppHandle) {
    let output = Command::new("/usr/bin/sqlite3")
        .args([
            db_path,
            "SELECT idx, step_type, status, LENGTH(permissions) FROM steps ORDER BY idx DESC LIMIT 1;"
        ])
        .output();

    if let Ok(out) = output {
        let stdout = String::from_utf8_lossy(&out.stdout).trim().to_string();
        if stdout.is_empty() {
            return;
        }

        let parts: Vec<&str> = stdout.split('|').collect();
        if parts.len() >= 3 {
            let idx = parts[0].parse::<usize>().unwrap_or(0);
            let step_type = parts[1].parse::<usize>().unwrap_or(0);
            let status = parts[2].parse::<usize>().unwrap_or(0);
            let perm_len = if parts.len() >= 4 {
                parts[3].parse::<usize>().unwrap_or(0)
            } else {
                0
            };

            let is_pending_permission = status == 2 && perm_len > 0;
            let is_pending_interactive = status == 9 && step_type != 15;
            let is_confirmation_required = is_pending_permission || is_pending_interactive;

            let map_key = format!("{}_{}", convo_id, idx);

            if is_confirmation_required {
                let is_new = {
                    let s = state.lock().unwrap();
                    !s.db_pending_steps.contains_key(&map_key)
                };

                if is_new {
                    log_msg(
                        app_handle,
                        &format!("[DB Scan] Detected pending step {} in Convo {} (Type {}, Status {}, PermLen {}). Setting delay detector.", idx, convo_id, step_type, status, perm_len),
                        "info",
                    );

                    let (tx, rx) = tokio::sync::oneshot::channel::<()>();
                    {
                        let mut s = state.lock().unwrap();
                        s.db_pending_steps.insert(map_key.clone(), tx);
                    }

                    let delay_ms = load_config().delay_ms;
                    let app_clone = app_handle.clone();
                    let convo_clone = convo_id.to_string();
                    let map_key_clone = map_key.clone();
                    let state_clone = state.clone();

                    tauri::async_runtime::spawn(async move {
                        tokio::select! {
                            _ = tokio::time::sleep(Duration::from_millis(delay_ms)) => {
                                {
                                    let mut s = state_clone.lock().unwrap();
                                    s.db_pending_steps.remove(&map_key_clone);
                                }
                                trigger_db_push(&convo_clone, idx, step_type, perm_len, &app_clone).await;
                            }
                            _ = rx => {}
                        }
                    });
                }
            } else {
                let mut s = state.lock().unwrap();
                let mut to_cancel = Vec::new();
                for (key, _) in s.db_pending_steps.iter() {
                    if key.starts_with(&format!("{}_", convo_id)) {
                        if let Some(p_idx_str) = key.split('_').nth(1) {
                            if let Ok(p_idx) = p_idx_str.parse::<usize>() {
                                if p_idx <= idx {
                                    to_cancel.push(key.clone());
                                }
                            }
                        }
                    }
                }
                for key in to_cancel {
                    if let Some(tx) = s.db_pending_steps.remove(&key) {
                        let p_idx = key.split('_').nth(1).unwrap();
                        log_msg(
                            app_handle,
                            &format!("[DB Scan] Step {} completed/cancelled in Convo {} (detected at Idx {}, Status {}). Cancelling push.", p_idx, convo_id, idx, status),
                            "info",
                        );
                        let _ = tx.send(());
                    }
                }
            }
        }
    }
}

async fn trigger_push(log: &LogLine, state: &Arc<Mutex<MonitorState>>, app_handle: &AppHandle) {
    let config = load_config();
    let step = log.step_index;
    let tool_calls = log.tool_calls.as_deref().unwrap_or(&[]);
    
    let tool_names = tool_calls.iter().map(|t| t.name.as_str()).collect::<Vec<&str>>().join(", ");
    
    let mut details = "无详细工具调用".to_string();
    if !tool_calls.is_empty() {
        details = tool_calls.iter().map(|t| {
            if t.name == "run_command" {
                let cmd = t.args.as_ref()
                    .and_then(|a| a.get("CommandLine"))
                    .and_then(|c| c.as_str())
                    .unwrap_or("未知");
                format!("命令: {}", cmd)
            } else if t.name == "ask_question" {
                let q = t.args.as_ref()
                    .and_then(|a| a.get("question"))
                    .and_then(|c| c.as_str())
                    .unwrap_or("有问题请回答");
                format!("提问: {}", q)
            } else if t.name == "ask_permission" {
                let action = t.args.as_ref()
                    .and_then(|a| a.get("Action"))
                    .and_then(|c| c.as_str())
                    .unwrap_or("未知");
                let target = t.args.as_ref()
                    .and_then(|a| a.get("Target"))
                    .and_then(|c| c.as_str())
                    .unwrap_or("未知");
                format!("权限请求: {} -> {}", action, target)
            } else {
                format!("工具: {}", t.name)
            }
        }).collect::<Vec<String>>().join("\n");
    }

    let time = local_time_string();
    let session = get_active_session_id(state);
    let source = "日志流监听";
    
    let has_question = tool_calls.iter().any(|t| t.name == "ask_question");
    let status = if has_question { "等待回答提问" } else { "等待授权批准" };

    let title_template = config.templates.as_ref()
        .and_then(|t| t.title_template.as_ref())
        .map(|s| s.as_str())
        .unwrap_or("Antigravity 需要您的确认");
        
    let body_template = config.templates.as_ref()
        .and_then(|t| t.body_template.as_ref())
        .map(|s| s.as_str())
        .unwrap_or("在第 {step} 步卡住了，等待您的确认授权。详情如下：\n{details}");

    let title = parse_template(title_template, step, &tool_names, &details, &time, &session, source, status);
    let body = parse_template(body_template, step, &tool_names, &details, &time, &session, source, status);

    log_msg(app_handle, &format!("[PUSH TRIGGERED] {} - {}", title, body.replace('\n', " ")), "info");

    let event_data = json!({
        "type": "push_sent",
        "message": body,
        "timestamp": epoch_ms(),
        "data": log
    });
    let _ = app_handle.emit("ui-event", event_data);

    let results = send_notification(&title, &body);
    log_msg(app_handle, &format!("Push results: {:?}", results), "info");
}

async fn trigger_db_push(convo_id: &str, idx: usize, step_type: usize, perm_len: usize, app_handle: &AppHandle) {
    let config = load_config();
    let title_template = config.templates.as_ref()
        .and_then(|t| t.title_template.as_ref())
        .map(|s| s.as_str())
        .unwrap_or("Antigravity 需要您的确认");
        
    let body_template = config.templates.as_ref()
        .and_then(|t| t.body_template.as_ref())
        .map(|s| s.as_str())
        .unwrap_or("在第 {step} 步卡住了，等待您的确认授权。详情如下：\n{details}");

    let mut details = "正在请求敏感工具或交互确认，请到电脑前查看并授权。".to_string();
    let mut tool_name = "交互确认";
    if step_type == 138 {
        details = "卡在 [提问] 界面，等待您的选择或回答。".to_string();
        tool_name = "提问";
    } else if step_type == 21 {
        details = "正在请求执行敏感终端命令，等待您的二次确认。".to_string();
        tool_name = "命令执行";
    } else if step_type == 31 {
        details = "正在请求访问外部网络 URL，等待您的授权确认。".to_string();
        tool_name = "网络请求";
    } else if perm_len > 0 {
        details = "正在请求执行敏感命令或文件写入权限，等待您的确认。".to_string();
        tool_name = "权限请求";
    }

    let time = local_time_string();
    let source = "数据库轮询";
    let status = if step_type == 138 { "等待回答提问" } else { "等待授权批准" };

    let title = parse_template(title_template, idx, tool_name, &details, &time, convo_id, source, status);
    let body = parse_template(body_template, idx, tool_name, &details, &time, convo_id, source, status);

    log_msg(app_handle, &format!("[DB PUSH TRIGGERED] {} - {}", title, body.replace('\n', " ")), "info");

    let event_data = json!({
        "type": "push_sent",
        "message": body,
        "timestamp": epoch_ms(),
        "data": { "step_index": idx, "stepType": step_type, "permLen": perm_len, "convoId": convo_id }
    });
    let _ = app_handle.emit("ui-event", event_data);

    let results = send_notification(&title, &body);
    log_msg(app_handle, &format!("DB Push results: {:?}", results), "info");
}

fn parse_template(
    tmpl: &str,
    step: usize,
    tools: &str,
    details: &str,
    time: &str,
    session: &str,
    source: &str,
    status: &str,
) -> String {
    tmpl.replace("{step}", &step.to_string())
        .replace("{tools}", tools)
        .replace("{details}", details)
        .replace("{time}", time)
        .replace("{session}", session)
        .replace("{source}", source)
        .replace("{status}", status)
}

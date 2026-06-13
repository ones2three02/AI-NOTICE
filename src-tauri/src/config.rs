use serde::{Deserialize, Serialize};
use std::fs;
use std::path::PathBuf;

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct PushChannelConfig {
    pub enabled: bool,
    pub key: Option<String>,
    pub url: Option<String>,
    pub method: Option<String>,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct MessageTemplateConfig {
    pub title_template: Option<String>,
    pub body_template: Option<String>,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Channels {
    pub bark: Option<PushChannelConfig>,
    pub pushdeer: Option<PushChannelConfig>,
    pub serverchan: Option<PushChannelConfig>,
    pub webhook: Option<PushChannelConfig>,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct AppConfig {
    pub port: u16,
    pub channels: Channels,
    pub delay_ms: u64,
    pub templates: Option<MessageTemplateConfig>,
}

fn get_config_path() -> PathBuf {
    let home = std::env::var("HOME").unwrap_or_else(|_| "/Users/croodslee".to_string());
    PathBuf::from(home).join(".ai-notice.json")
}

pub fn load_config() -> AppConfig {
    let path = get_config_path();
    if path.exists() {
        if let Ok(data) = fs::read_to_string(&path) {
            if let Ok(config) = serde_json::from_str::<AppConfig>(&data) {
                return config;
            }
        }
    }
    get_default_config()
}

pub fn save_config(config: &AppConfig) -> Result<(), String> {
    let path = get_config_path();
    let data = serde_json::to_string_pretty(config).map_err(|e| e.to_string())?;
    fs::write(path, data).map_err(|e| e.to_string())?;
    Ok(())
}

pub fn get_default_config() -> AppConfig {
    AppConfig {
        port: 3344,
        channels: Channels {
            bark: Some(PushChannelConfig {
                enabled: false,
                key: None,
                url: Some("https://api.day.app/YOUR_KEY/".to_string()),
                method: None,
            }),
            pushdeer: Some(PushChannelConfig {
                enabled: false,
                key: Some("".to_string()),
                url: None,
                method: None,
            }),
            serverchan: Some(PushChannelConfig {
                enabled: false,
                key: Some("".to_string()),
                url: None,
                method: None,
            }),
            webhook: Some(PushChannelConfig {
                enabled: false,
                key: None,
                url: Some("".to_string()),
                method: Some("POST".to_string()),
            }),
        },
        delay_ms: 1500,
        templates: Some(MessageTemplateConfig {
            title_template: Some("[AI-Notice] 智能体执行挂起 · 等待确认 (第 {step} 步)".to_string()),
            body_template: Some("====================================\n  AI-NOTICE 状态告警 (SESSION PENDING)\n====================================\n会话编号: {session}\n执行步数: Step #{step}\n触发时间: {time}\n检测通道: {source}\n当前状态: ⚠️ {status}\n\n------------------------------------\n  工 具 调 用 明 细 (TOOL CALLS)\n------------------------------------\n{details}\n\n------------------------------------\n  说 明\n------------------------------------\n当前任务正在请求敏感工具授权或正在交互提问，系统已临时挂起进程。请回到电脑前完成授权以继续执行。".to_string()),
        }),
    }
}

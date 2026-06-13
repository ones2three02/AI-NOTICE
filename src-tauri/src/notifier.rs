use crate::config::{load_config, PushChannelConfig};
use serde::{Deserialize, Serialize};
use serde_json::json;

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct PushResult {
    pub channel: String,
    pub success: bool,
    pub error: Option<String>,
}

pub fn send_notification(title: &str, body: &str) -> Vec<PushResult> {
    let config = load_config();
    let mut results = Vec::new();

    // 1. Bark Channel
    if let Some(ref bark_cfg) = config.channels.bark {
        if bark_cfg.enabled {
            match send_bark(bark_cfg, title, body) {
                Ok(_) => results.push(PushResult {
                    channel: "bark".to_string(),
                    success: true,
                    error: None,
                }),
                Err(e) => results.push(PushResult {
                    channel: "bark".to_string(),
                    success: false,
                    error: Some(e),
                }),
            }
        }
    }

    // 2. PushDeer Channel
    if let Some(ref pd_cfg) = config.channels.pushdeer {
        if pd_cfg.enabled {
            match send_pushdeer(pd_cfg, title, body) {
                Ok(_) => results.push(PushResult {
                    channel: "pushdeer".to_string(),
                    success: true,
                    error: None,
                }),
                Err(e) => results.push(PushResult {
                    channel: "pushdeer".to_string(),
                    success: false,
                    error: Some(e),
                }),
            }
        }
    }

    // 3. ServerChan Channel
    if let Some(ref sc_cfg) = config.channels.serverchan {
        if sc_cfg.enabled {
            match send_serverchan(sc_cfg, title, body) {
                Ok(_) => results.push(PushResult {
                    channel: "serverchan".to_string(),
                    success: true,
                    error: None,
                }),
                Err(e) => results.push(PushResult {
                    channel: "serverchan".to_string(),
                    success: false,
                    error: Some(e),
                }),
            }
        }
    }

    // 4. Webhook Channel
    if let Some(ref wh_cfg) = config.channels.webhook {
        if wh_cfg.enabled {
            match send_webhook(wh_cfg, title, body) {
                Ok(_) => results.push(PushResult {
                    channel: "webhook".to_string(),
                    success: true,
                    error: None,
                }),
                Err(e) => results.push(PushResult {
                    channel: "webhook".to_string(),
                    success: false,
                    error: Some(e),
                }),
            }
        }
    }

    results
}

fn send_bark(cfg: &PushChannelConfig, title: &str, body: &str) -> Result<(), String> {
    let raw_url = cfg.url.as_deref().unwrap_or("https://api.day.app/");
    let mut base_url = "https://api.day.app".to_string();
    let mut device_key = raw_url.to_string();

    // Parse URL like: https://api.day.app/KEY/ or http://domain/KEY/
    if raw_url.starts_with("http://") || raw_url.starts_with("https://") {
        let parts: Vec<&str> = raw_url.split("://").collect();
        if parts.len() == 2 {
            let protocol = parts[0];
            let domain_and_key: Vec<&str> = parts[1].split('/').collect();
            if domain_and_key.len() >= 2 {
                let domain = domain_and_key[0];
                device_key = domain_and_key[1].to_string();
                base_url = format!("{}://{}", protocol, domain);
            }
        }
    }

    let url = format!("{}/push", base_url);
    let resp = ureq::post(&url)
        .send_json(json!({
            "title": title,
            "body": body,
            "device_key": device_key,
            "group": "Antigravity",
            "icon": "https://raw.githubusercontent.com/ones2three02/AI-NOTICE/main/assets/icon.png",
            "sound": "calypso"
        }))
        .map_err(|e| e.to_string())?;

    if resp.status() == 200 {
        Ok(())
    } else {
        Err(format!("HTTP Status {}", resp.status()))
    }
}

fn send_pushdeer(cfg: &PushChannelConfig, title: &str, body: &str) -> Result<(), String> {
    let key = cfg.key.as_deref().ok_or("PushDeer key is empty")?;
    if key.is_empty() {
        return Err("PushDeer key is empty".to_string());
    }

    let resp = ureq::post("https://api2.pushdeer.com/message/push")
        .send_form(&[
            ("pushkey", key),
            ("text", title),
            ("desp", body),
            ("type", "markdown"),
        ])
        .map_err(|e| e.to_string())?;

    let json: serde_json::Value = resp.into_json().map_err(|e| e.to_string())?;
    
    // Check if json["content"]["result"] exists and has length > 0
    if let Some(content) = json.get("content") {
        if let Some(result) = content.get("result") {
            if result.is_array() && !result.as_array().unwrap().is_empty() {
                return Ok(());
            }
        }
    }
    Err(format!("PushDeer failed: {:?}", json))
}

fn send_serverchan(cfg: &PushChannelConfig, title: &str, body: &str) -> Result<(), String> {
    let key = cfg.key.as_deref().ok_or("ServerChan key is empty")?;
    if key.is_empty() {
        return Err("ServerChan key is empty".to_string());
    }

    let url = format!("https://sctapi.ftqq.com/{}.send", key);
    let resp = ureq::post(&url)
        .send_form(&[
            ("title", title),
            ("desp", body),
        ])
        .map_err(|e| e.to_string())?;

    let json: serde_json::Value = resp.into_json().map_err(|e| e.to_string())?;
    if let Some(data) = json.get("data") {
        if let Some(error) = data.get("error") {
            if error.as_str() == Some("SUCCESS") {
                return Ok(());
            }
        }
    }
    Err(format!("ServerChan failed: {:?}", json))
}

fn send_webhook(cfg: &PushChannelConfig, title: &str, body: &str) -> Result<(), String> {
    let url = cfg.url.as_deref().ok_or("Webhook URL is empty")?;
    if url.is_empty() {
        return Err("Webhook URL is empty".to_string());
    }

    let method = cfg.method.as_deref().unwrap_or("POST");

    let resp = if method == "POST" {
        ureq::post(url)
            .send_json(json!({
                "title": title,
                "body": body,
                "timestamp": std::time::SystemTime::now()
                    .duration_since(std::time::UNIX_EPOCH)
                    .unwrap_or_default()
                    .as_millis() as u64
            }))
            .map_err(|e| e.to_string())?
    } else {
        // GET method, append query parameters
        let parsed_url = url::Url::parse(url).map_err(|e| e.to_string())?;
        let mut final_url = parsed_url.clone();
        {
            let mut query = final_url.query_pairs_mut();
            query.append_pair("title", title);
            query.append_pair("body", body);
        }
        ureq::get(final_url.as_str())
            .call()
            .map_err(|e| e.to_string())?
    };

    if resp.status() >= 200 && resp.status() < 300 {
        Ok(())
    } else {
        Err(format!("HTTP Status {}", resp.status()))
    }
}

use std::fs;
use std::path::PathBuf;
use std::process::Command;

const SERVICE_LABEL: &str = "com.ones2three02.ai-notice";

fn get_plist_path() -> PathBuf {
    let home = std::env::var("HOME").unwrap_or_else(|_| "/Users/croodslee".to_string());
    PathBuf::from(home).join("Library").join("LaunchAgents").join(format!("{}.plist", SERVICE_LABEL))
}

#[derive(serde::Serialize, Clone, Debug)]
pub struct ServiceStatus {
    pub loaded: bool,
    pub pid: Option<u32>,
    pub last_exit_code: Option<i32>,
}

pub fn get_service_status() -> ServiceStatus {
    let output = Command::new("launchctl")
        .args(["list"])
        .output();

    if let Ok(out) = output {
        let stdout = String::from_utf8_lossy(&out.stdout);
        for line in stdout.lines() {
            if line.contains(SERVICE_LABEL) {
                let parts: Vec<&str> = line.split_whitespace().collect();
                if parts.len() >= 2 {
                    let pid = parts[0].parse::<u32>().ok();
                    let last_exit_code = parts[1].parse::<i32>().ok();
                    return ServiceStatus {
                        loaded: true,
                        pid,
                        last_exit_code,
                    };
                }
                return ServiceStatus {
                    loaded: true,
                    pid: None,
                    last_exit_code: None,
                };
            }
        }
    }
    ServiceStatus {
        loaded: false,
        pid: None,
        last_exit_code: None,
    }
}

pub fn install_service() -> Result<(), String> {
    let home = std::env::var("HOME").unwrap_or_else(|_| "/Users/croodslee".to_string());
    let plist_path = get_plist_path();
    
    let exe_path = std::env::current_exe()
        .map_err(|e| format!("无法获取可执行文件路径: {}", e))?;
    
    let final_exe_path = if exe_path.to_string_lossy().contains("/Applications/") {
        "/Applications/ai-notice.app/Contents/MacOS/ai-notice".to_string()
    } else {
        exe_path.to_string_lossy().into_owned()
    };

    let log_dir = PathBuf::from(&home).join(".ai-notice-logs");
    if !log_dir.exists() {
        fs::create_dir_all(&log_dir).map_err(|e| e.to_string())?;
    }

    let log_path = log_dir.join("service.log").to_string_lossy().into_owned();
    let err_log_path = log_dir.join("service.err.log").to_string_lossy().into_owned();
    let working_dir = PathBuf::from(&final_exe_path).parent()
        .map(|p| p.to_string_lossy().into_owned())
        .unwrap_or_else(|| "/Applications".to_string());

    let plist_content = format!(
        r#"<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
    <key>Label</key>
    <string>{}</string>
    <key>ProgramArguments</key>
    <array>
        <string>{}</string>
        <string>daemon</string>
    </array>
    <key>RunAtLoad</key>
    <true/>
    <key>KeepAlive</key>
    <true/>
    <key>StandardOutPath</key>
    <string>{}</string>
    <key>StandardErrorPath</key>
    <string>{}</string>
    <key>WorkingDirectory</key>
    <string>{}</string>
</dict>
</plist>"#,
        SERVICE_LABEL, final_exe_path, log_path, err_log_path, working_dir
    );

    let launch_agents_dir = plist_path.parent().ok_or("无法获取plist上级目录")?;
    if !launch_agents_dir.exists() {
        fs::create_dir_all(launch_agents_dir).map_err(|e| e.to_string())?;
    }

    fs::write(&plist_path, plist_content).map_err(|e| e.to_string())?;

    let _ = Command::new("launchctl")
        .args(["unload", &plist_path.to_string_lossy()])
        .output();

    let load_output = Command::new("launchctl")
        .args(["load", "-w", &plist_path.to_string_lossy()])
        .output()
        .map_err(|e| format!("执行 launchctl load 失败: {}", e))?;

    if load_output.status.success() {
        Ok(())
    } else {
        let err_msg = String::from_utf8_lossy(&load_output.stderr).to_string();
        Err(format!("Launchctl load 错误: {}", err_msg))
    }
}

pub fn uninstall_service() -> Result<(), String> {
    let plist_path = get_plist_path();
    if plist_path.exists() {
        let _ = Command::new("launchctl")
            .args(["unload", &plist_path.to_string_lossy()])
            .output();
        
        fs::remove_file(plist_path).map_err(|e| e.to_string())?;
    }
    Ok(())
}

pub fn start_service() -> Result<(), String> {
    let output = Command::new("launchctl")
        .args(["start", SERVICE_LABEL])
        .output()
        .map_err(|e| e.to_string())?;
    if output.status.success() {
        Ok(())
    } else {
        Err(String::from_utf8_lossy(&output.stderr).to_string())
    }
}

pub fn stop_service() -> Result<(), String> {
    let output = Command::new("launchctl")
        .args(["stop", SERVICE_LABEL])
        .output()
        .map_err(|e| e.to_string())?;
    if output.status.success() {
        Ok(())
    } else {
        Err(String::from_utf8_lossy(&output.stderr).to_string())
    }
}

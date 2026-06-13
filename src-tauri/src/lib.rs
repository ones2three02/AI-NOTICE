mod config;
mod notifier;
mod monitor;
mod daemon;

use tauri::menu::{Menu, MenuItem};
use tauri::tray::TrayIconBuilder;
use tauri::Manager;

#[tauri::command]
fn get_config() -> Result<config::AppConfig, String> {
    Ok(config::load_config())
}

#[tauri::command]
fn save_config(config: config::AppConfig) -> Result<(), String> {
    config::save_config(&config)
}

#[tauri::command]
fn get_status() -> Result<daemon::ServiceStatus, String> {
    Ok(daemon::get_service_status())
}

#[tauri::command]
fn install_service() -> Result<(), String> {
    daemon::install_service()
}

#[tauri::command]
fn uninstall_service() -> Result<(), String> {
    daemon::uninstall_service()
}

#[tauri::command]
fn start_service() -> Result<(), String> {
    daemon::start_service()
}

#[tauri::command]
fn stop_service() -> Result<(), String> {
    daemon::stop_service()
}

#[tauri::command]
fn send_test_push() -> Result<Vec<notifier::PushResult>, String> {
    let config = config::load_config();
    let step = 99;
    let tool_names = "run_command, ask_permission";
    let details = "命令: npm run test\n权限请求: write_file -> /Users/croodslee/workspace";
    
    let time = "00:00:00".to_string();
    let session = "test-session-95e7c237";
    let source = "测试控制台";
    let status = "测试挂起模拟";

    let title_template = config.templates.as_ref()
        .and_then(|t| t.title_template.as_ref())
        .map(|s| s.as_str())
        .unwrap_or("Antigravity 需要您的确认");
        
    let body_template = config.templates.as_ref()
        .and_then(|t| t.body_template.as_ref())
        .map(|s| s.as_str())
        .unwrap_or("在第 {step} 步卡住了，等待您的确认授权。详情如下：\n{details}");

    let parse_template = |tmpl: &str| {
        tmpl.replace("{step}", &step.to_string())
            .replace("{tools}", tool_names)
            .replace("{details}", details)
            .replace("{time}", &time)
            .replace("{session}", session)
            .replace("{source}", source)
            .replace("{status}", status)
    };

    let title = parse_template(title_template);
    let body = parse_template(body_template);

    Ok(notifier::send_notification(&title, &body))
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            let args: Vec<String> = std::env::args().collect();
            let is_daemon = args.contains(&"daemon".to_string());
            
            if is_daemon {
                if let Some(window) = app.get_webview_window("main") {
                    let _ = window.hide();
                }
            }

            // 启动后台日志与数据库监听
            let app_handle = app.handle().clone();
            monitor::start_monitor(app_handle);

            // 创建托盘菜单
            let open = MenuItem::with_id(app, "open", "打开控制中心", true, None::<&str>)?;
            let quit = MenuItem::with_id(app, "quit", "退出", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&open, &quit])?;

            let _tray = TrayIconBuilder::new()
                .icon(app.default_window_icon().unwrap().clone())
                .menu(&menu)
                .on_menu_event(|app, event| {
                    match event.id.as_ref() {
                        "quit" => {
                            app.exit(0);
                        }
                        "open" => {
                            if let Some(window) = app.get_webview_window("main") {
                                let _ = window.show();
                                let _ = window.set_focus();
                            }
                        }
                        _ => {}
                    }
                })
                .build(app)?;

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_config,
            save_config,
            get_status,
            install_service,
            uninstall_service,
            start_service,
            stop_service,
            send_test_push
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

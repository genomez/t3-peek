use crate::remote_vm;
use crate::settings::SettingsManager;
use crate::tray;
use crate::types::{
    DisplayMonitorInfo, EnvironmentSummary, MonitorSettings, MonitorSnapshot, RemoteTestResult,
    RemoteVmConfig, TaskbarMetrics,
};
use crate::window_manager;
use std::sync::RwLock;
use tauri::{AppHandle, Emitter, Manager, State, WebviewWindow};
use tauri_plugin_autostart::ManagerExt;
use tauri_plugin_opener::OpenerExt;

pub struct SnapshotStore {
    pub latest: RwLock<MonitorSnapshot>,
}

impl Default for SnapshotStore {
    fn default() -> Self {
        Self {
            latest: RwLock::new(MonitorSnapshot::default()),
        }
    }
}

#[tauri::command]
pub fn get_snapshot(store: State<'_, SnapshotStore>) -> MonitorSnapshot {
    store
        .latest
        .read()
        .map(|g| g.clone())
        .unwrap_or_default()
}

#[tauri::command]
pub fn get_settings(mgr: State<'_, SettingsManager>) -> MonitorSettings {
    mgr.get()
}

#[tauri::command]
pub fn save_settings(
    app: AppHandle,
    mgr: State<'_, SettingsManager>,
    mut settings: MonitorSettings,
    reset_floating_offset: Option<bool>,
) -> Result<MonitorSettings, String> {
    let current = mgr.get();
    settings.floating_offset = if reset_floating_offset.unwrap_or(false)
        || settings.anchor != current.anchor
        || settings.monitor_index != current.monitor_index
    {
        None
    } else {
        current.floating_offset
    };
    let saved = mgr.save(settings)?;
    if let Some(win) = app.get_webview_window("overlay") {
        window_manager::apply_overlay_window_flags(&win, &saved);
    }
    window_manager::apply_overlay_layout(&app, &saved);
    crate::ensure_shortcuts_registered(&app, &saved);
    let _ = app.emit("t3-settings-changed", &saved);
    Ok(saved)
}

#[tauri::command]
pub fn reset_settings(
    app: AppHandle,
    mgr: State<'_, SettingsManager>,
) -> Result<MonitorSettings, String> {
    let saved = mgr.reset()?;
    if let Some(win) = app.get_webview_window("overlay") {
        window_manager::apply_overlay_window_flags(&win, &saved);
    }
    window_manager::apply_overlay_layout(&app, &saved);
    crate::ensure_shortcuts_registered(&app, &saved);
    let _ = app.emit("t3-settings-changed", &saved);
    Ok(saved)
}

#[tauri::command]
pub fn get_monitors(app: AppHandle) -> Vec<DisplayMonitorInfo> {
    window_manager::list_monitors(&app)
}

#[tauri::command]
pub fn get_taskbar_metrics(app: AppHandle, mgr: State<'_, SettingsManager>) -> TaskbarMetrics {
    let settings = mgr.get();
    window_manager::measure_taskbar_metrics(&app, &settings)
}

#[tauri::command]
pub fn set_overlay_dimensions(
    app: AppHandle,
    mgr: State<'_, SettingsManager>,
    width: f64,
    height: f64,
    popover_open: bool,
) {
    let settings = mgr.get();
    window_manager::update_overlay_dimensions(&app, &settings, width, height, popover_open);
}

#[tauri::command]
pub fn drag_overlay(
    app: AppHandle,
    window: WebviewWindow,
    mgr: State<'_, SettingsManager>,
    action: window_manager::DragAction,
) -> Result<(), String> {
    if window.label() != "overlay" {
        return Err("Only the HUD can initiate a HUD drag.".to_string());
    }
    let mut settings = mgr.get();
    let Some(offset) = window_manager::drag_floating_overlay(&app, &window, &settings, action)?
    else {
        return Ok(());
    };
    settings.floating_offset = Some(offset);
    let saved = mgr.save(settings);
    match saved {
        Ok(saved) => {
            window_manager::apply_overlay_layout(&app, &saved);
            let _ = app.emit("t3-settings-changed", &saved);
            Ok(())
        }
        Err(error) => {
            window_manager::apply_overlay_layout(&app, &mgr.get());
            Err(error)
        }
    }
}

#[tauri::command]
pub fn toggle_overlay(app: AppHandle) {
    tray::toggle_overlay_visibility(&app);
}

#[tauri::command]
pub fn set_click_through_locked(
    app: AppHandle,
    mgr: State<'_, SettingsManager>,
    locked: bool,
) -> Result<MonitorSettings, String> {
    let mut settings = mgr.get();
    settings.click_through_locked = locked;
    let saved = mgr.save(settings)?;
    if let Some(win) = app.get_webview_window("overlay") {
        window_manager::apply_overlay_window_flags(&win, &saved);
    }
    let _ = app.emit("t3-settings-changed", &saved);
    Ok(saved)
}

#[tauri::command]
pub fn open_settings_window(app: AppHandle) {
    tray::show_settings_window(&app);
}

#[tauri::command]
pub fn open_in_t3(
    app: AppHandle,
    workspace_root: Option<String>,
    thread_id: Option<String>,
) -> Result<(), String> {
    // 1. Prefer deep-linking directly to the specific thread via `t3code://thread/<id>`
    //    (works for both local and remote cloud VM threads in the running T3 Code desktop app)
    if let Some(tid) = thread_id.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        let uri = format!("t3code://thread/{tid}");
        if app.opener().open_url(&uri, None::<&str>).is_ok() {
            return Ok(());
        }
    }

    // 2. Fallback to launching T3 Code into the local workspace via `t3 app` (only if the path exists locally)
    if let Some(root) = workspace_root.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        if std::path::Path::new(root).exists() {
            let cli_bin = remote_vm::resolve_t3_cli();
            let mut cmd = std::process::Command::new(&cli_bin);
            cmd.args(["app", root]);
            #[cfg(windows)]
            {
                use std::os::windows::process::CommandExt;
                cmd.creation_flags(0x08000000);
            }
            if cmd.spawn().is_ok() {
                return Ok(());
            }
        }
    }

    // 3. Fallback to opening T3 Code's root protocol handler
    if app.opener().open_url("t3code://", None::<&str>).is_ok() {
        return Ok(());
    }

    // 4. macOS app fallback when neither `t3code://` nor `t3` CLI is registered
    #[cfg(target_os = "macos")]
    {
        if std::process::Command::new("/usr/bin/open")
            .args(["-a", "T3 Code"])
            .spawn()
            .is_ok()
        {
            return Ok(());
        }
    }

    Err("Could not open T3 Code".to_string())
}

#[tauri::command]
pub async fn test_remote_vm(vm: RemoteVmConfig) -> RemoteTestResult {
    remote_vm::test_remote_vm(&vm).await
}

#[tauri::command]
pub async fn discover_linked_environments() -> Vec<EnvironmentSummary> {
    remote_vm::discover_linked_environments().await
}

#[tauri::command]
pub fn get_auto_start(app: AppHandle) -> bool {
    app.autolaunch().is_enabled().unwrap_or(false)
}

#[tauri::command]
pub fn set_auto_start(app: AppHandle, enabled: bool) -> Result<bool, String> {
    let autolaunch = app.autolaunch();
    if enabled {
        autolaunch
            .enable()
            .map_err(|e| format!("Failed to enable auto-start: {e}"))?;
        #[cfg(windows)]
        ensure_quoted_windows_run_entry();
    } else {
        autolaunch
            .disable()
            .map_err(|e| format!("Failed to disable auto-start: {e}"))?;
    }
    Ok(autolaunch.is_enabled().unwrap_or(enabled))
}

#[cfg(windows)]
fn ensure_quoted_windows_run_entry() {
    if let Ok(exe) = std::env::current_exe() {
        let exe_str = exe.to_string_lossy();
        let quoted = format!("\"{exe_str}\" --minimized");
        let mut cmd = std::process::Command::new("reg");
        cmd.args([
            "add",
            r"HKCU\Software\Microsoft\Windows\CurrentVersion\Run",
            "/v",
            "T3 Peek",
            "/t",
            "REG_SZ",
            "/d",
            &quoted,
            "/f",
        ]);
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x08000000);
        let _ = cmd.output();
    }
}

#[tauri::command]
pub fn get_app_version(app: AppHandle) -> String {
    app.package_info().version.to_string()
}

#[tauri::command]
pub fn get_platform() -> String {
    std::env::consts::OS.to_string()
}

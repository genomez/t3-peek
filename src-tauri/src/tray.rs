use crate::settings::SettingsManager;
use crate::types::{MonitorSnapshot, PlacementMode};
use crate::window_manager;
use std::sync::{Mutex, OnceLock};
use tauri::{
    menu::{Menu, MenuItem, PredefinedMenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Emitter, Manager,
};

pub const TRAY_ID: &str = "t3-monitor-tray";

pub fn setup_tray(app: &AppHandle) -> Result<(), tauri::Error> {
    let show_settings = MenuItem::with_id(app, "open_settings", "Open Settings", true, None::<&str>)?;
    let toggle_hud = MenuItem::with_id(app, "toggle_hud", "Toggle HUD Visibility", true, None::<&str>)?;
    let toggle_taskbar = MenuItem::with_id(
        app,
        "toggle_taskbar",
        "Switch Floating / Taskbar Mode",
        true,
        None::<&str>,
    )?;
    let toggle_lock = MenuItem::with_id(
        app,
        "toggle_lock",
        "Toggle Click-Through Lock",
        true,
        None::<&str>,
    )?;
    let sep = PredefinedMenuItem::separator(app)?;
    let quit = MenuItem::with_id(app, "quit", "Quit T3 Peek", true, None::<&str>)?;

    let menu = Menu::with_items(
        app,
        &[
            &show_settings,
            &toggle_hud,
            &toggle_taskbar,
            &toggle_lock,
            &sep,
            &quit,
        ],
    )?;

    let mut builder = TrayIconBuilder::with_id(TRAY_ID)
        .menu(&menu)
        .tooltip("T3 Peek — Starting...")
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id.as_ref() {
            "open_settings" => show_settings_window(app),
            "toggle_hud" => toggle_overlay_visibility(app),
            "toggle_taskbar" => toggle_placement_mode(app),
            "toggle_lock" => toggle_click_through(app),
            "quit" => app.exit(0),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                show_settings_window(tray.app_handle());
            }
        });

    if let Some(icon) = app.default_window_icon() {
        builder = builder.icon(icon.clone());
    }

    builder.build(app)?;
    Ok(())
}

pub fn update_tray_status(app: &AppHandle, snapshot: &MonitorSnapshot) {
    static LAST_TOOLTIP: OnceLock<Mutex<String>> = OnceLock::new();
    #[cfg(target_os = "macos")]
    static LAST_TITLE: OnceLock<Mutex<String>> = OnceLock::new();

    let Some(tray) = app.tray_by_id(TRAY_ID) else {
        return;
    };

    let status_line = if !snapshot.server_online {
        "T3 Peek — T3 Code Offline".to_string()
    } else if snapshot.attention_count > 0 {
        format!(
            "T3 Peek — {} running · {} waiting for you",
            snapshot.working_count, snapshot.attention_count
        )
    } else if snapshot.working_count > 0 {
        format!(
            "T3 Peek — {} running · {}/min actions",
            snapshot.working_count, snapshot.events_per_minute
        )
    } else {
        format!(
            "T3 Peek — Idle ({} finished today)",
            snapshot.completed_today_count
        )
    };

    let tooltip_changed = LAST_TOOLTIP
        .get_or_init(|| Mutex::new(String::new()))
        .lock()
        .map(|mut prev| {
            if *prev != status_line {
                *prev = status_line.clone();
                true
            } else {
                false
            }
        })
        .unwrap_or(true);
    if tooltip_changed {
        let _ = tray.set_tooltip(Some(&status_line));
    }

    #[cfg(target_os = "macos")]
    {
        let menu_title = if !snapshot.server_online {
            "T3 Off".to_string()
        } else if snapshot.attention_count > 0 {
            format!("{} run · !{}", snapshot.working_count, snapshot.attention_count)
        } else if snapshot.working_count > 0 {
            format!("{} run", snapshot.working_count)
        } else {
            "T3 Idle".to_string()
        };
        let title_changed = LAST_TITLE
            .get_or_init(|| Mutex::new(String::new()))
            .lock()
            .map(|mut prev| {
                if *prev != menu_title {
                    *prev = menu_title.clone();
                    true
                } else {
                    false
                }
            })
            .unwrap_or(true);
        if title_changed {
            let _ = tray.set_title(Some(&menu_title));
        }
    }
}

pub fn show_settings_window(app: &AppHandle) {
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.unminimize();
        let _ = win.show();
        let _ = win.set_focus();
    }
}

pub fn toggle_overlay_visibility(app: &AppHandle) {
    let Some(mgr) = app.try_state::<SettingsManager>() else {
        return;
    };
    let mut settings = mgr.get();
    settings.overlay_visible = !settings.overlay_visible;
    if let Ok(saved) = mgr.save(settings) {
        if let Some(win) = app.get_webview_window("overlay") {
            window_manager::apply_overlay_window_flags(&win, &saved);
        }
        let _ = app.emit("t3-settings-changed", &saved);
    }
}

pub fn toggle_click_through(app: &AppHandle) {
    let Some(mgr) = app.try_state::<SettingsManager>() else {
        return;
    };
    let mut settings = mgr.get();
    settings.click_through_locked = !settings.click_through_locked;
    if let Ok(saved) = mgr.save(settings) {
        if let Some(win) = app.get_webview_window("overlay") {
            window_manager::apply_overlay_window_flags(&win, &saved);
        }
        let _ = app.emit("t3-settings-changed", &saved);
    }
}

pub fn toggle_placement_mode(app: &AppHandle) {
    let Some(mgr) = app.try_state::<SettingsManager>() else {
        return;
    };
    let mut settings = mgr.get();
    settings.placement_mode = match settings.placement_mode {
        PlacementMode::Floating => PlacementMode::Taskbar,
        PlacementMode::Taskbar => PlacementMode::Floating,
    };
    if let Ok(saved) = mgr.save(settings) {
        window_manager::apply_overlay_layout(app, &saved);
        let _ = app.emit("t3-settings-changed", &saved);
    }
}

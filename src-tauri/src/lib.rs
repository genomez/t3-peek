mod commands;
mod notifications;
mod provider_limits;
mod remote_vm;
mod settings;
mod t3_sqlite;
mod tray;
mod types;
mod window_manager;

use commands::SnapshotStore;
use notifications::AlertTracker;
use remote_vm::RemoteVmCache;
use settings::SettingsManager;
use std::time::{Duration, Instant};
use tauri::{Emitter, Manager, WindowEvent};
use tauri_plugin_autostart::MacosLauncher;
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};
use tauri_plugin_notification::NotificationExt;
#[cfg(windows)]
use types::PlacementMode;
use window_manager::OverlayLayoutState;

pub fn run() {
    env_logger::Builder::from_env(env_logger::Env::default().default_filter_or("info")).init();

    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, argv, _cwd| {
            let minimized = argv.iter().any(|a| a == "--minimized");
            if !minimized {
                tray::show_settings_window(app);
            }
            if let Some(mgr) = app.try_state::<SettingsManager>() {
                let settings = mgr.get();
                if settings.overlay_visible {
                    window_manager::apply_overlay_layout(app, &settings);
                }
                ensure_shortcuts_registered(app, &settings);
            }
        }))
        .plugin(tauri_plugin_autostart::init(
            MacosLauncher::LaunchAgent,
            Some(vec!["--minimized"]),
        ))
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .setup(|app| {
            let config_dir = app
                .path()
                .app_config_dir()
                .unwrap_or_else(|_| dirs::config_dir().unwrap_or_default().join("t3-monitor"));
            let settings_mgr = SettingsManager::new(config_dir);
            let initial_settings = settings_mgr.get();

            app.manage(settings_mgr);
            app.manage(SnapshotStore::default());
            app.manage(OverlayLayoutState::default());

            if let Err(err) = tray::setup_tray(app.handle()) {
                log::warn!("Failed to initialize system tray: {err}");
            }

            // Configure overlay window flags & initial placement
            if let Some(overlay_win) = app.get_webview_window("overlay") {
                window_manager::apply_overlay_window_flags(&overlay_win, &initial_settings);
                window_manager::apply_overlay_layout(app.handle(), &initial_settings);
            }

            // Hide settings window on close instead of terminating the background HUD
            if let Some(main_win) = app.get_webview_window("main") {
                let main_clone = main_win.clone();
                main_win.on_window_event(move |event| {
                    if let WindowEvent::CloseRequested { api, .. } = event {
                        api.prevent_close();
                        let _ = main_clone.hide();
                    }
                });

                // If launched with --minimized (auto-start on boot), keep Settings hidden
                let start_minimized = std::env::args().any(|a| a == "--minimized");
                if start_minimized {
                    let _ = main_win.hide();
                }
            }

            ensure_shortcuts_registered(app.handle(), &initial_settings);

            // Spawn background telemetry polling loop
            let app_handle = app.handle().clone();
            tauri::async_runtime::spawn(async move {
                telemetry_loop(app_handle).await;
            });

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::get_snapshot,
            commands::get_settings,
            commands::save_settings,
            commands::reset_settings,
            commands::get_monitors,
            commands::get_taskbar_metrics,
            commands::set_overlay_dimensions,
            commands::toggle_overlay,
            commands::set_click_through_locked,
            commands::open_settings_window,
            commands::open_in_t3,
            commands::test_remote_vm,
            commands::discover_linked_environments,
            commands::get_auto_start,
            commands::set_auto_start,
            commands::get_app_version,
            commands::get_platform,
        ])
        .run(tauri::generate_context!())
        .expect("error while running T3 Peek");
}

pub(crate) fn ensure_shortcuts_registered(
    app: &tauri::AppHandle,
    settings: &types::MonitorSettings,
) {
    let gs = app.global_shortcut();

    let toggle_hud = settings.toggle_overlay_shortcut.trim();
    if !toggle_hud.is_empty() && !gs.is_registered(toggle_hud) {
        if let Err(err) = gs.on_shortcut(toggle_hud, |app_handle, _shortcut, event| {
            if event.state() == ShortcutState::Pressed {
                tray::toggle_overlay_visibility(app_handle);
            }
        }) {
            log::warn!("Could not register HUD toggle shortcut '{toggle_hud}': {err}");
        }
    }

    let toggle_lock = settings.toggle_lock_shortcut.trim();
    if !toggle_lock.is_empty() && !gs.is_registered(toggle_lock) {
        if let Err(err) = gs.on_shortcut(toggle_lock, |app_handle, _shortcut, event| {
            if event.state() == ShortcutState::Pressed {
                tray::toggle_click_through(app_handle);
            }
        }) {
            log::warn!("Could not register click-through shortcut '{toggle_lock}': {err}");
        }
    }
}

async fn telemetry_loop(app: tauri::AppHandle) {
    let mut alert_tracker = AlertTracker::default();
    let mut remote_cache = RemoteVmCache::default();
    let mut peer_ssh_cache = RemoteVmCache::default();
    let mut last_linked_probe: Option<Instant> = None;
    let mut cached_linked_envs = Vec::new();
    let mut last_peer_ssh_discovery: Option<Instant> = None;
    let mut peer_ssh_bindings: std::collections::HashMap<String, String> =
        std::collections::HashMap::new();
    let mut last_limits_probe: Option<Instant> = None;
    let mut last_limits_dir: Option<String> = None;
    let mut cached_provider_limits = Vec::new();
    let mut last_shortcut_retry = Instant::now();

    let peer_ssh_discovery_enabled = || {
        app.try_state::<SettingsManager>()
            .is_some_and(|m| m.peer_ssh_discovery_enabled())
    };

    loop {
        let settings = app
            .try_state::<SettingsManager>()
            .map(|m| m.get())
            .unwrap_or_default();

        let override_dir = settings.t3_data_dir_override.clone();
        let mut snapshot = tokio::task::spawn_blocking(move || {
            t3_sqlite::read_local_snapshot(override_dir.as_deref())
        })
        .await
        .unwrap_or_default();

        // Refresh configured T3 Code provider limits / rolling usage windows every 5s
        // (or immediately when the resolved T3 data directory changes)
        let dir_changed = last_limits_dir.as_deref() != Some(snapshot.data_dir.as_str());
        let should_refresh_limits = dir_changed
            || last_limits_probe
                .map(|t| t.elapsed() >= Duration::from_secs(5))
                .unwrap_or(true);
        if should_refresh_limits {
            last_limits_probe = Some(Instant::now());
            last_limits_dir = Some(snapshot.data_dir.clone());
            let dir_for_limits = std::path::PathBuf::from(snapshot.data_dir.clone());
            cached_provider_limits = tokio::task::spawn_blocking(move || {
                provider_limits::read_provider_limits(&dir_for_limits)
            })
            .await
            .unwrap_or_default();
        }
        snapshot.provider_limits = cached_provider_limits.clone();

        // Periodically refresh linked T3 peer reachability (every 20s)
        if settings.include_linked_environments {
            let should_refresh = last_linked_probe
                .map(|t| t.elapsed() >= Duration::from_secs(20))
                .unwrap_or(true);
            if should_refresh {
                last_linked_probe = Some(Instant::now());
                let discovered = remote_vm::discover_linked_environments().await;
                if !discovered.is_empty() {
                    cached_linked_envs = discovered;
                }
            }
            for peer in &cached_linked_envs {
                if let Some(existing) = snapshot.environments.iter_mut().find(|e| e.id == peer.id) {
                    existing.status = peer.status.clone();
                    existing.last_updated_at = peer.last_updated_at.clone();
                    existing.last_error = peer.last_error.clone();
                    if existing.url.is_none() {
                        existing.url = peer.url.clone();
                    }
                } else {
                    snapshot.environments.push(peer.clone());
                }
            }
        } else {
            snapshot.environments.retain(|e| e.kind == "local");
        }

        if settings.include_linked_environments && peer_ssh_discovery_enabled() {
            // Match hosts in ~/.ssh/config against linked T3 peers.
            let linked_peer_ids: Vec<String> = snapshot
                .environments
                .iter()
                .filter(|e| e.kind == "linked_peer")
                .map(|e| e.id.clone())
                .collect();
            let should_discover_ssh = !linked_peer_ids.is_empty()
                && last_peer_ssh_discovery
                    .map(|t| t.elapsed() >= Duration::from_secs(60))
                    .unwrap_or(true);
            if should_discover_ssh {
                last_peer_ssh_discovery = Some(Instant::now());
                let found = remote_vm::discover_peer_ssh_bindings(
                    &linked_peer_ids,
                    &peer_ssh_discovery_enabled,
                )
                .await;
                peer_ssh_bindings.extend(found);
            }

            // Poll each auto-bound linked peer every 4s for live cloud threads & running counts
            let bound_peers: Vec<(String, String, String)> = snapshot
                .environments
                .iter()
                .filter(|e| e.kind == "linked_peer")
                .filter_map(|e| {
                    peer_ssh_bindings
                        .get(&e.id)
                        .map(|alias| (e.id.clone(), e.label.clone(), alias.clone()))
                })
                .collect();

            for (peer_id, peer_label, ssh_alias) in bound_peers {
                if !peer_ssh_discovery_enabled() {
                    break;
                }
                // Skip if user already configured this exact SSH target manually in remote_vms
                if settings
                    .remote_vms
                    .iter()
                    .any(|v| v.enabled && v.ssh_target.eq_ignore_ascii_case(&ssh_alias))
                {
                    continue;
                }
                let stale = peer_ssh_cache
                    .entries
                    .get(&peer_id)
                    .map(|c| c.fetched_at.elapsed() >= Duration::from_secs(4))
                    .unwrap_or(true);
                if stale {
                    let res =
                        remote_vm::poll_linked_peer_via_ssh(&peer_id, &peer_label, &ssh_alias)
                            .await;
                    if !peer_ssh_discovery_enabled() {
                        break;
                    }
                    peer_ssh_cache.entries.insert(peer_id.clone(), res);
                }
                if let Some(entry) = peer_ssh_cache.entries.get(&peer_id) {
                    if let Some(env_mut) =
                        snapshot.environments.iter_mut().find(|e| e.id == peer_id)
                    {
                        env_mut.working_count = entry.env_summary.working_count;
                        env_mut.attention_count = entry.env_summary.attention_count;
                        env_mut.ssh_host = Some(ssh_alias);
                        if entry.env_summary.status == "online" {
                            env_mut.status = "online".to_string();
                        }
                        if entry.env_summary.last_updated_at.is_some() {
                            env_mut.last_updated_at = entry.env_summary.last_updated_at.clone();
                        }
                    }
                    snapshot.working_count += entry.env_summary.working_count;
                    snapshot.attention_count += entry.env_summary.attention_count;
                    snapshot.subagent_active_count += entry.subagent_active_count;
                    snapshot.workflow_active_count += entry.workflow_active_count;
                    snapshot.threads.extend(entry.threads.clone());
                }
            }
        } else {
            last_peer_ssh_discovery = None;
            peer_ssh_bindings.clear();
            peer_ssh_cache.entries.clear();
        }

        // Poll enabled SSH remote VMs (e.g. OCI Oracle Cloud VM) at their own interval
        for vm in settings.remote_vms.iter().filter(|v| v.enabled) {
            let poll_every = Duration::from_secs(vm.poll_interval_sec.clamp(3, 60));
            let stale = remote_cache
                .entries
                .get(&vm.id)
                .map(|c| c.fetched_at.elapsed() >= poll_every)
                .unwrap_or(true);
            if stale {
                let res = remote_vm::poll_remote_vm(vm).await;
                remote_cache.entries.insert(vm.id.clone(), res);
            }
            if let Some(entry) = remote_cache.entries.get(&vm.id) {
                snapshot.environments.push(entry.env_summary.clone());
                snapshot.working_count += entry.env_summary.working_count;
                snapshot.attention_count += entry.env_summary.attention_count;
                snapshot.subagent_active_count += entry.subagent_active_count;
                snapshot.workflow_active_count += entry.workflow_active_count;
                snapshot.threads.extend(entry.threads.clone());
            }
        }

        // Re-sort combined local + remote threads so attention & working always bubble to the top
        snapshot.threads.sort_by(|a, b| {
            t3_sqlite::thread_sort_rank(a)
                .cmp(&t3_sqlite::thread_sort_rank(b))
                .then_with(|| b.updated_at.cmp(&a.updated_at))
        });

        // Diff state transitions for alerts & OS notifications
        let alerts = alert_tracker.diff(&snapshot, &settings);
        for alert in alerts {
            let _ = app.emit("t3-alert", &alert);
            if settings.enable_os_notifications {
                let (title, body) = match alert.kind.as_str() {
                    "attention" => (
                        format!("T3 Peek · Waiting on you ({})", alert.environment_label),
                        format!("{} — {}", alert.title, alert.project_title),
                    ),
                    "failed" => (
                        format!("T3 Peek · Thread hit an error ({})", alert.environment_label),
                        format!("{} — {}", alert.title, alert.project_title),
                    ),
                    _ => (
                        format!("T3 Peek · Thread finished ({})", alert.environment_label),
                        format!("{} — {}", alert.title, alert.project_title),
                    ),
                };
                let _ = app.notification().builder().title(title).body(body).show();
            }
        }

        // Store latest snapshot & broadcast to windows
        if let Some(store) = app.try_state::<SnapshotStore>() {
            if let Ok(mut guard) = store.latest.write() {
                *guard = snapshot.clone();
            }
        }
        let _ = app.emit("t3-snapshot", &snapshot);
        tray::update_tray_status(&app, &snapshot);

        // Keep Windows Taskbar docked HUD cleanly layered above Shell_TrayWnd
        #[cfg(windows)]
        if settings.overlay_visible && settings.placement_mode == PlacementMode::Taskbar {
            if let Some(win) = app.get_webview_window("overlay") {
                window_manager::reassert_win32_topmost(&win);
            }
        }

        // Self-heal global shortcuts if another app/old instance briefly held them at boot
        if last_shortcut_retry.elapsed() >= Duration::from_secs(10) {
            last_shortcut_retry = Instant::now();
            ensure_shortcuts_registered(&app, &settings);
        }

        tokio::time::sleep(Duration::from_millis(
            settings.polling_interval_ms.clamp(400, 10_000),
        ))
        .await;
    }
}

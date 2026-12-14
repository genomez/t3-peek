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
use std::collections::HashMap;
use std::sync::{Arc, Mutex, RwLock};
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
            commands::drag_overlay,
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

#[derive(Default)]
struct RemoteTelemetryState {
    linked_envs: Vec<types::EnvironmentSummary>,
    peer_ssh_bindings: HashMap<String, String>,
    peer_ssh_cache: RemoteVmCache,
    remote_cache: RemoteVmCache,
}

async fn remote_telemetry_loop(
    app: tauri::AppHandle,
    shared: Arc<RwLock<RemoteTelemetryState>>,
    local_peers: Arc<RwLock<Vec<(String, String)>>>,
) {
    let mut last_linked_probe: Option<Instant> = None;
    let mut last_peer_ssh_discovery: Option<Instant> = None;

    let peer_ssh_discovery_enabled = || {
        app.try_state::<SettingsManager>()
            .is_some_and(|m| m.peer_ssh_discovery_enabled())
    };

    loop {
        let settings = app
            .try_state::<SettingsManager>()
            .map(|m| m.get())
            .unwrap_or_default();

        // 1. Refresh linked T3 peer reachability via CLI every 20s (off the local poll loop)
        let mut all_peers: HashMap<String, String> = HashMap::new();
        if settings.include_linked_environments {
            let should_refresh_cli = last_linked_probe
                .map(|t| t.elapsed() >= Duration::from_secs(20))
                .unwrap_or(true);
            if should_refresh_cli {
                last_linked_probe = Some(Instant::now());
                let discovered = remote_vm::discover_linked_environments().await;
                if !discovered.is_empty() {
                    if let Ok(mut guard) = shared.write() {
                        guard.linked_envs = discovered;
                    }
                }
            }

            if let Ok(guard) = local_peers.read() {
                for (id, label) in guard.iter() {
                    all_peers.insert(id.clone(), label.clone());
                }
            }
            if let Ok(guard) = shared.read() {
                for env in &guard.linked_envs {
                    all_peers
                        .entry(env.id.clone())
                        .or_insert_with(|| env.label.clone());
                }
            }
        }

        // 2. Opt-in automatic SSH peer discovery & clearing when disabled
        if settings.include_linked_environments && peer_ssh_discovery_enabled() {
            let peer_ids: Vec<String> = all_peers.keys().cloned().collect();
            let should_discover_ssh = !peer_ids.is_empty()
                && last_peer_ssh_discovery
                    .map(|t| t.elapsed() >= Duration::from_secs(60))
                    .unwrap_or(true);
            if should_discover_ssh {
                last_peer_ssh_discovery = Some(Instant::now());
                let found = remote_vm::discover_peer_ssh_bindings(
                    &peer_ids,
                    &peer_ssh_discovery_enabled,
                )
                .await;
                if !found.is_empty() && peer_ssh_discovery_enabled() {
                    if let Ok(mut guard) = shared.write() {
                        guard.peer_ssh_bindings.extend(found);
                    }
                }
            }
        } else {
            last_peer_ssh_discovery = None;
            if let Ok(mut guard) = shared.write() {
                guard.peer_ssh_bindings.clear();
                guard.peer_ssh_cache.entries.clear();
            }
        }

        // 3. Poll stale opt-in peer SSH targets + enabled manual SSH VMs concurrently
        let mut peer_poll_tasks: tokio::task::JoinSet<(String, remote_vm::CachedRemoteResult)> =
            tokio::task::JoinSet::new();
        let mut vm_poll_tasks: tokio::task::JoinSet<(String, remote_vm::CachedRemoteResult)> =
            tokio::task::JoinSet::new();

        if let Ok(guard) = shared.read() {
            if settings.include_linked_environments && peer_ssh_discovery_enabled() {
                for (peer_id, peer_label) in &all_peers {
                    let Some(ssh_alias) = guard.peer_ssh_bindings.get(peer_id) else {
                        continue;
                    };
                    if settings
                        .remote_vms
                        .iter()
                        .any(|v| v.enabled && v.ssh_target.eq_ignore_ascii_case(ssh_alias))
                    {
                        continue;
                    }
                    let stale = guard
                        .peer_ssh_cache
                        .entries
                        .get(peer_id)
                        .map(|c| c.fetched_at.elapsed() >= Duration::from_secs(4))
                        .unwrap_or(true);
                    if stale {
                        let pid = peer_id.clone();
                        let plabel = peer_label.clone();
                        let alias = ssh_alias.clone();
                        peer_poll_tasks.spawn(async move {
                            let res =
                                remote_vm::poll_linked_peer_via_ssh(&pid, &plabel, &alias).await;
                            (pid, res)
                        });
                    }
                }
            }

            for vm in settings.remote_vms.iter().filter(|v| v.enabled) {
                let poll_every = Duration::from_secs(vm.poll_interval_sec.clamp(3, 60));
                let stale = guard
                    .remote_cache
                    .entries
                    .get(&vm.id)
                    .map(|c| c.fetched_at.elapsed() >= poll_every)
                    .unwrap_or(true);
                if stale {
                    let vm_cfg = vm.clone();
                    let key = vm.id.clone();
                    vm_poll_tasks.spawn(async move {
                        let res = remote_vm::poll_remote_vm(&vm_cfg).await;
                        (key, res)
                    });
                }
            }
        }

        while let Some(joined) = peer_poll_tasks.join_next().await {
            if !peer_ssh_discovery_enabled() {
                peer_poll_tasks.abort_all();
                if let Ok(mut guard) = shared.write() {
                    guard.peer_ssh_bindings.clear();
                    guard.peer_ssh_cache.entries.clear();
                }
                break;
            }
            if let Ok((peer_id, res)) = joined {
                if let Ok(mut guard) = shared.write() {
                    guard.peer_ssh_cache.entries.insert(peer_id, res);
                }
            }
        }

        while let Some(joined) = vm_poll_tasks.join_next().await {
            if let Ok((key, res)) = joined {
                if let Ok(mut guard) = shared.write() {
                    guard.remote_cache.entries.insert(key, res);
                }
            }
        }

        tokio::time::sleep(Duration::from_secs(1)).await;
    }
}

async fn telemetry_loop(app: tauri::AppHandle) {
    let mut alert_tracker = AlertTracker::default();
    let sqlite_reader = Arc::new(Mutex::new(t3_sqlite::LocalSqliteReader::default()));
    let remote_state = Arc::new(RwLock::new(RemoteTelemetryState::default()));
    let local_peers: Arc<RwLock<Vec<(String, String)>>> = Arc::new(RwLock::new(Vec::new()));

    // Run slow CLI & SSH probes on an independent background task so local HUD updates never stall
    {
        let app_for_remote = app.clone();
        let state_for_remote = Arc::clone(&remote_state);
        let peers_for_remote = Arc::clone(&local_peers);
        tauri::async_runtime::spawn(async move {
            remote_telemetry_loop(app_for_remote, state_for_remote, peers_for_remote).await;
        });
    }

    let mut last_limits_probe: Option<Instant> = None;
    let mut last_limits_dir: Option<String> = None;
    let mut cached_provider_limits = Vec::new();
    let mut last_emitted_snapshot: Option<types::MonitorSnapshot> = None;
    let mut last_shortcut_retry = Instant::now();

    loop {
        let settings = app
            .try_state::<SettingsManager>()
            .map(|m| m.get())
            .unwrap_or_default();

        let override_dir = settings.t3_data_dir_override.clone();
        let limits_due = last_limits_probe
            .map(|t| t.elapsed() >= Duration::from_secs(5))
            .unwrap_or(true);
        let prev_limits_dir = last_limits_dir.clone();
        let reader_arc = Arc::clone(&sqlite_reader);

        let (mut snapshot, refreshed_limits) = tokio::task::spawn_blocking(move || {
            let mut guard = match reader_arc.lock() {
                Ok(g) => g,
                Err(poisoned) => poisoned.into_inner(),
            };
            let snap = guard.read_local_snapshot(override_dir.as_deref());
            let dir_changed = prev_limits_dir.as_deref() != Some(snap.data_dir.as_str());
            let limits = if limits_due || dir_changed {
                let dir_for_limits = std::path::PathBuf::from(snap.data_dir.as_str());
                let shared_conn = guard.connection_for_dir(&dir_for_limits);
                Some(provider_limits::read_provider_limits_with_conn(
                    &dir_for_limits,
                    shared_conn,
                ))
            } else {
                None
            };
            (snap, limits)
        })
        .await
        .unwrap_or_else(|_| (types::MonitorSnapshot::default(), None));

        if let Some(limits) = refreshed_limits {
            last_limits_probe = Some(Instant::now());
            last_limits_dir = Some(snapshot.data_dir.clone());
            cached_provider_limits = limits;
        }
        snapshot.provider_limits = cached_provider_limits.clone();

        // Share local DB linked peers with the background remote task
        if settings.include_linked_environments {
            let db_peers: Vec<(String, String)> = snapshot
                .environments
                .iter()
                .filter(|e| e.kind == "linked_peer")
                .map(|e| (e.id.clone(), e.label.clone()))
                .collect();
            if let Ok(mut guard) = local_peers.write() {
                if *guard != db_peers {
                    *guard = db_peers;
                }
            }
        }

        // Merge latest cached remote telemetry (lock-free of network I/O)
        if let Ok(remote) = remote_state.read() {
            if settings.include_linked_environments {
                for peer in &remote.linked_envs {
                    if let Some(existing) =
                        snapshot.environments.iter_mut().find(|e| e.id == peer.id)
                    {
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

                if settings.discover_linked_peers_over_ssh {
                    let bound_peers: Vec<(String, String)> = snapshot
                        .environments
                        .iter()
                        .filter(|e| e.kind == "linked_peer")
                        .filter_map(|e| {
                            remote
                                .peer_ssh_bindings
                                .get(&e.id)
                                .map(|alias| (e.id.clone(), alias.clone()))
                        })
                        .collect();

                    for (peer_id, ssh_alias) in bound_peers {
                        if settings
                            .remote_vms
                            .iter()
                            .any(|v| v.enabled && v.ssh_target.eq_ignore_ascii_case(&ssh_alias))
                        {
                            continue;
                        }
                        if let Some(entry) = remote.peer_ssh_cache.entries.get(&peer_id) {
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
                                    env_mut.last_updated_at =
                                        entry.env_summary.last_updated_at.clone();
                                }
                            }
                            snapshot.working_count += entry.env_summary.working_count;
                            snapshot.attention_count += entry.env_summary.attention_count;
                            snapshot.subagent_active_count += entry.subagent_active_count;
                            snapshot.workflow_active_count += entry.workflow_active_count;
                            snapshot.threads.extend(entry.threads.clone());
                        }
                    }
                }
            } else {
                snapshot.environments.retain(|e| e.kind == "local");
            }

            for vm in settings.remote_vms.iter().filter(|v| v.enabled) {
                if let Some(entry) = remote.remote_cache.entries.get(&vm.id) {
                    snapshot.environments.push(entry.env_summary.clone());
                    snapshot.working_count += entry.env_summary.working_count;
                    snapshot.attention_count += entry.env_summary.attention_count;
                    snapshot.subagent_active_count += entry.subagent_active_count;
                    snapshot.workflow_active_count += entry.workflow_active_count;
                    snapshot.threads.extend(entry.threads.clone());
                }
            }
        } else if !settings.include_linked_environments {
            snapshot.environments.retain(|e| e.kind == "local");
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

        // Only update SnapshotStore, broadcast IPC events, and refresh tray tooltip when content changed
        let changed = last_emitted_snapshot
            .as_ref()
            .is_none_or(|prev| !prev.same_content(&snapshot));
        if changed {
            if let Some(store) = app.try_state::<SnapshotStore>() {
                if let Ok(mut guard) = store.latest.write() {
                    *guard = snapshot.clone();
                }
            }
            let _ = app.emit("t3-snapshot", &snapshot);
            tray::update_tray_status(&app, &snapshot);
            last_emitted_snapshot = Some(snapshot);
        }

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

use crate::types::{EnvironmentSummary, MonitorSnapshot, ThreadSummary};
use chrono::{DateTime, Duration, Local, TimeZone, Utc};
use rusqlite::{Connection, OpenFlags};
use serde::Deserialize;
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ServerRuntimeFile {
    pid: Option<u32>,
    server_version: Option<String>,
    started_at: Option<String>,
}

pub fn resolve_t3_userdata_dir(override_dir: Option<&str>) -> PathBuf {
    if let Some(raw) = override_dir.map(str::trim).filter(|s| !s.is_empty()) {
        let p = PathBuf::from(raw);
        if p.join("statev2.sqlite").exists() {
            return p;
        }
        if p.join("userdata").join("statev2.sqlite").exists() {
            return p.join("userdata");
        }
        return p;
    }

    if let Ok(env_home) = std::env::var("T3CODE_HOME") {
        let trimmed = env_home.trim();
        if !trimmed.is_empty() {
            let p = PathBuf::from(trimmed);
            if p.join("userdata").exists() {
                return p.join("userdata");
            }
            return p;
        }
    }

    dirs::home_dir()
        .unwrap_or_else(|| PathBuf::from("."))
        .join(".t3")
        .join("userdata")
}

pub fn read_local_snapshot(override_dir: Option<&str>) -> MonitorSnapshot {
    let data_dir = resolve_t3_userdata_dir(override_dir);
    let mut snapshot = MonitorSnapshot {
        generated_at: Utc::now().to_rfc3339(),
        data_dir: data_dir.to_string_lossy().to_string(),
        ..MonitorSnapshot::default()
    };

    // 1. Check server-runtime.json for liveness and version
    let runtime_path = data_dir.join("server-runtime.json");
    if let Ok(raw) = fs::read_to_string(&runtime_path) {
        if let Ok(rt) = serde_json::from_str::<ServerRuntimeFile>(&raw) {
            snapshot.server_version = rt.server_version;
            snapshot.server_started_at = rt.started_at;
            if let Some(pid) = rt.pid {
                snapshot.server_online = is_pid_alive(pid);
            }
        }
    }

    let db_path = data_dir.join("statev2.sqlite");
    if !db_path.exists() {
        snapshot.environments.push(EnvironmentSummary {
            id: "local".to_string(),
            label: "Local".to_string(),
            kind: "local".to_string(),
            status: "offline".to_string(),
            url: None,
            ssh_host: None,
            working_count: 0,
            attention_count: 0,
            last_updated_at: Some(snapshot.generated_at.clone()),
            last_error: Some(format!("T3 Code database not found at {}", db_path.display())),
        });
        return snapshot;
    }

    match read_from_sqlite_path(&db_path, snapshot.server_online) {
        Ok(mut parsed) => {
            parsed.server_version = snapshot.server_version;
            parsed.server_started_at = snapshot.server_started_at;
            parsed.data_dir = snapshot.data_dir;
            parsed
        }
        Err(err) => {
            snapshot.environments.push(EnvironmentSummary {
                id: "local".to_string(),
                label: "Local".to_string(),
                kind: "local".to_string(),
                status: "error".to_string(),
                url: None,
                ssh_host: None,
                working_count: 0,
                attention_count: 0,
                last_updated_at: Some(snapshot.generated_at.clone()),
                last_error: Some(err),
            });
            snapshot
        }
    }
}

pub fn read_from_sqlite_path(db_path: &Path, server_online: bool) -> Result<MonitorSnapshot, String> {
    let conn = Connection::open_with_flags(
        db_path,
        OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_NO_MUTEX,
    )
    .map_err(|e| format!("Could not open statev2.sqlite: {e}"))?;

    let _ = conn.busy_timeout(std::time::Duration::from_millis(300));
    read_from_connection(&conn, server_online)
}

pub fn read_from_connection(conn: &Connection, server_online: bool) -> Result<MonitorSnapshot, String> {
    let now = Utc::now();
    let mut snapshot = MonitorSnapshot {
        generated_at: now.to_rfc3339(),
        server_online,
        ..MonitorSnapshot::default()
    };

    // Pending runtime requests (approvals / user input) grouped by thread_id
    let mut pending_by_thread: HashMap<String, (usize, Option<String>)> = HashMap::new();
    if table_exists(conn, "orchestration_v2_projection_runtime_requests") {
        if let Ok(mut stmt) = conn.prepare(
            "SELECT thread_id, kind FROM orchestration_v2_projection_runtime_requests
             WHERE status NOT IN ('resolved', 'cancelled', 'expired', 'completed', 'rejected')
               AND resolved_at IS NULL",
        ) {
            if let Ok(rows) = stmt.query_map([], |row| {
                Ok((
                    row.get::<_, String>(0)?,
                    row.get::<_, Option<String>>(1)?,
                ))
            }) {
                for item in rows.flatten() {
                    let entry = pending_by_thread.entry(item.0).or_insert((0, None));
                    entry.0 += 1;
                    if entry.1.is_none() {
                        entry.1 = item.1;
                    }
                }
            }
        }
    }

    // Active subagents grouped by parent thread_id
    let mut active_subagents_by_thread: HashMap<String, usize> = HashMap::new();
    let mut total_active_subagents = 0usize;
    if table_exists(conn, "orchestration_v2_projection_subagents") {
        if let Ok(mut stmt) = conn.prepare(
            "SELECT thread_id, status FROM orchestration_v2_projection_subagents
             WHERE completed_at IS NULL
               AND lower(status) IN ('running', 'working', 'starting', 'queued', 'preparing', 'active')",
        ) {
            if let Ok(rows) = stmt.query_map([], |row| row.get::<_, String>(0)) {
                for tid in rows.flatten() {
                    *active_subagents_by_thread.entry(tid).or_insert(0) += 1;
                    total_active_subagents += 1;
                }
            }
        }
    }

    // Active workflow runs
    let mut workflow_active_count = 0usize;
    if table_exists(conn, "workflow_runs") {
        if let Ok(count) = conn.query_row(
            "SELECT COUNT(*) FROM workflow_runs
             WHERE ended_at IS NULL AND lower(status) IN ('running', 'waiting', 'starting', 'queued')",
            [],
            |r| r.get::<_, i64>(0),
        ) {
            workflow_active_count = count.max(0) as usize;
        }
    }

    // Latest run per thread + completed today / failed recent stats
    struct RunInfo {
        run_id: String,
        status: String,
        provider: Option<String>,
        model: Option<String>,
        requested_at: Option<String>,
        ordinal: i64,
    }
    let mut latest_run_by_thread: HashMap<String, RunInfo> = HashMap::new();
    let mut completed_today_count = 0usize;
    let mut failed_recent_count = 0usize;
    let local_midnight = Local::now()
        .date_naive()
        .and_hms_opt(0, 0, 0)
        .and_then(|naive| Local.from_local_datetime(&naive).earliest())
        .map(|dt| dt.with_timezone(&Utc).to_rfc3339())
        .unwrap_or_else(|| {
            now.date_naive()
                .and_hms_opt(0, 0, 0)
                .map(|dt| DateTime::<Utc>::from_naive_utc_and_offset(dt, Utc).to_rfc3339())
                .unwrap_or_default()
        });
    let day_start = local_midnight;
    let recent_cutoff = (now - Duration::hours(24)).to_rfc3339();

    if table_exists(conn, "orchestration_v2_projection_runs") {
        if let Ok(c) = conn.query_row(
            "SELECT COUNT(*) FROM orchestration_v2_projection_runs
             WHERE status = 'completed' AND completed_at >= ?1",
            [&day_start],
            |r| r.get::<_, i64>(0),
        ) {
            completed_today_count = c.max(0) as usize;
        }
        if let Ok(c) = conn.query_row(
            "SELECT COUNT(*) FROM orchestration_v2_projection_runs
             WHERE status = 'failed' AND COALESCE(completed_at, requested_at) >= ?1",
            [&recent_cutoff],
            |r| r.get::<_, i64>(0),
        ) {
            failed_recent_count = c.max(0) as usize;
        }

        if let Ok(mut stmt) = conn.prepare(
            "SELECT r.thread_id, r.run_id, r.status, r.provider, r.requested_at, r.ordinal, r.payload_json
             FROM orchestration_v2_projection_runs r
             INNER JOIN (
               SELECT thread_id, MAX(ordinal) AS max_ord
               FROM orchestration_v2_projection_runs
               GROUP BY thread_id
             ) latest ON r.thread_id = latest.thread_id AND r.ordinal = latest.max_ord",
        ) {
            if let Ok(rows) = stmt.query_map([], |row| {
                let payload_str: Option<String> = row.get(6)?;
                let model = payload_str.as_deref().and_then(extract_model_from_json);
                Ok((
                    row.get::<_, String>(0)?,
                    RunInfo {
                        run_id: row.get(1)?,
                        status: row.get(2)?,
                        provider: row.get(3)?,
                        model,
                        requested_at: row.get(4)?,
                        ordinal: row.get(5)?,
                    },
                ))
            }) {
                for (tid, info) in rows.flatten() {
                    let replace = match latest_run_by_thread.get(&tid) {
                        Some(existing) => info.ordinal >= existing.ordinal,
                        None => true,
                    };
                    if replace {
                        latest_run_by_thread.insert(tid, info);
                    }
                }
            }
        }
    }

    // Threads joined with projects (always prioritize active/waiting runs so they can never be truncated by LIMIT)
    let mut threads: Vec<ThreadSummary> = Vec::new();
    if table_exists(conn, "orchestration_v2_projection_threads") {
        let has_projects = table_exists(conn, "projection_projects");
        let has_runs = table_exists(conn, "orchestration_v2_projection_runs");
        let active_order = if has_runs {
            "CASE WHEN EXISTS (
               SELECT 1 FROM orchestration_v2_projection_runs r
               WHERE r.thread_id = t.thread_id
                 AND r.status IN ('running', 'starting', 'preparing', 'queued', 'waiting')
                 AND r.ordinal = (SELECT MAX(r2.ordinal) FROM orchestration_v2_projection_runs r2 WHERE r2.thread_id = t.thread_id)
             ) THEN 0 ELSE 1 END, "
        } else {
            ""
        };
        let sql = if has_projects {
            format!(
                "SELECT t.thread_id, t.project_id, COALESCE(p.title, 'Workspace'), p.workspace_root,
                        t.title, t.default_provider, t.updated_at, t.payload_json
                 FROM orchestration_v2_projection_threads t
                 LEFT JOIN projection_projects p ON p.project_id = t.project_id
                 WHERE t.deleted_at IS NULL AND t.archived_at IS NULL
                   AND t.thread_id NOT LIKE 'thread:subagent:%'
                 ORDER BY {active_order}t.updated_at DESC
                 LIMIT 40"
            )
        } else {
            format!(
                "SELECT t.thread_id, t.project_id, 'Workspace', NULL,
                        t.title, t.default_provider, t.updated_at, t.payload_json
                 FROM orchestration_v2_projection_threads t
                 WHERE t.deleted_at IS NULL AND t.archived_at IS NULL
                   AND t.thread_id NOT LIKE 'thread:subagent:%'
                 ORDER BY {active_order}t.updated_at DESC
                 LIMIT 40"
            )
        };

        if let Ok(mut stmt) = conn.prepare(&sql) {
            if let Ok(rows) = stmt.query_map([], |row| {
                Ok((
                    row.get::<_, String>(0)?,
                    row.get::<_, Option<String>>(1)?,
                    row.get::<_, String>(2)?,
                    row.get::<_, Option<String>>(3)?,
                    row.get::<_, String>(4)?,
                    row.get::<_, Option<String>>(5)?,
                    row.get::<_, String>(6)?,
                    row.get::<_, Option<String>>(7)?,
                ))
            }) {
                for (
                    thread_id,
                    project_id,
                    project_title,
                    workspace_root,
                    title,
                    default_provider,
                    updated_at,
                    payload_json,
                ) in rows.flatten()
                {
                    let is_subagent_thread = thread_id.starts_with("thread:subagent:")
                        || payload_json
                            .as_deref()
                            .map(is_subagent_payload)
                            .unwrap_or(false);
                    let branch = payload_json.as_deref().and_then(extract_branch_from_json);
                    let thread_model = payload_json.as_deref().and_then(extract_model_from_json);

                    let run = latest_run_by_thread.get(&thread_id);
                    let (pending_count, pending_kind) = pending_by_thread
                        .get(&thread_id)
                        .cloned()
                        .unwrap_or((0, None));
                    let active_subagents = active_subagents_by_thread
                        .get(&thread_id)
                        .copied()
                        .unwrap_or(0);

                    let raw_status = run
                        .map(|r| r.status.as_str())
                        .unwrap_or("idle");
                    let normalized_status = normalize_status(raw_status, pending_count, server_online);

                    threads.push(ThreadSummary {
                        thread_id,
                        project_id,
                        project_title,
                        workspace_root,
                        title,
                        status: normalized_status,
                        environment_id: "local".to_string(),
                        environment_label: "Local".to_string(),
                        is_remote: false,
                        provider: run
                            .and_then(|r| r.provider.clone())
                            .or(default_provider),
                        model: run.and_then(|r| r.model.clone()).or(thread_model),
                        branch,
                        active_run_id: run.map(|r| r.run_id.clone()),
                        started_at: run.and_then(|r| r.requested_at.clone()),
                        updated_at,
                        pending_request_count: pending_count,
                        pending_request_kind: pending_kind,
                        active_subagents,
                        is_subagent_thread,
                    });
                }
            }
        }
    }

    // Sort threads: attention first, then running, then most recently updated
    threads.sort_by(|a, b| {
        thread_sort_rank(a)
            .cmp(&thread_sort_rank(b))
            .then_with(|| b.updated_at.cmp(&a.updated_at))
    });

    // Activity sparkline: 30 buckets * 5 seconds = 150 seconds sliding window
    let (activity_series, events_per_minute) = read_activity_sparkline(conn, now);

    let working_count = threads
        .iter()
        .filter(|t| !t.is_subagent_thread && is_working_status(&t.status))
        .count();
    let attention_count: usize = threads.iter().map(|t| t.pending_request_count).sum();

    // Environments list: Local + linked peers from DB
    let mut environments = vec![EnvironmentSummary {
        id: "local".to_string(),
        label: "Local".to_string(),
        kind: "local".to_string(),
        status: if server_online { "online" } else { "offline" }.to_string(),
        url: None,
        ssh_host: None,
        working_count,
        attention_count,
        last_updated_at: Some(now.to_rfc3339()),
        last_error: None,
    }];

    if table_exists(conn, "peer_environment_links") {
        let has_expires_at = column_exists(conn, "peer_environment_links", "expires_at");
        let peer_sql = if has_expires_at {
            "SELECT environment_id, label, urls_json, last_reached_at, last_error, expires_at
             FROM peer_environment_links
             ORDER BY linked_at DESC"
        } else {
            "SELECT environment_id, label, urls_json, last_reached_at, last_error, NULL
             FROM peer_environment_links
             ORDER BY linked_at DESC"
        };
        if let Ok(mut stmt) = conn.prepare(peer_sql) {
            if let Ok(rows) = stmt.query_map([], |row| {
                let urls_raw: Option<String> = row.get(2)?;
                let first_url = urls_raw
                    .as_deref()
                    .and_then(|s| serde_json::from_str::<Vec<String>>(s).ok())
                    .and_then(|mut v| if v.is_empty() { None } else { Some(v.remove(0)) });
                let last_error: Option<String> = row.get(4)?;
                let expires_at: Option<String> = row.get(5)?;
                let is_expired = expires_at
                    .as_deref()
                    .and_then(|s| DateTime::parse_from_rfc3339(s).ok())
                    .map(|dt| dt.with_timezone(&Utc) <= now)
                    .unwrap_or(false);
                let status = if last_error.is_some() {
                    "error"
                } else if is_expired {
                    "offline"
                } else {
                    "reachable"
                };
                Ok(EnvironmentSummary {
                    id: row.get(0)?,
                    label: row.get(1)?,
                    kind: "linked_peer".to_string(),
                    status: status.to_string(),
                    url: first_url,
                    ssh_host: None,
                    working_count: 0,
                    attention_count: 0,
                    last_updated_at: row.get(3)?,
                    last_error: if is_expired && last_error.is_none() {
                        Some("Peer link expired".to_string())
                    } else {
                        last_error
                    },
                })
            }) {
                for env in rows.flatten() {
                    environments.push(env);
                }
            }
        }
    }

    snapshot.working_count = working_count;
    snapshot.attention_count = attention_count;
    snapshot.subagent_active_count = total_active_subagents;
    snapshot.workflow_active_count = workflow_active_count;
    snapshot.completed_today_count = completed_today_count;
    snapshot.failed_recent_count = failed_recent_count;
    snapshot.threads = threads;
    snapshot.environments = environments;
    snapshot.activity_series = activity_series;
    snapshot.events_per_minute = events_per_minute;
    Ok(snapshot)
}

fn read_activity_sparkline(conn: &Connection, now: DateTime<Utc>) -> (Vec<u32>, u32) {
    const BUCKETS: usize = 30;
    const BUCKET_SECS: i64 = 5;
    let mut series = vec![0u32; BUCKETS];
    let mut last_minute = 0u32;

    if !table_exists(conn, "orchestration_v2_projection_turn_items") {
        return (series, 0);
    }

    let window_start = (now - Duration::seconds((BUCKETS as i64) * BUCKET_SECS)).to_rfc3339();
    if let Ok(mut stmt) = conn.prepare(
        "SELECT updated_at FROM orchestration_v2_projection_turn_items
         WHERE updated_at >= ?1
         ORDER BY updated_at DESC
         LIMIT 600",
    ) {
        if let Ok(rows) = stmt.query_map([&window_start], |row| row.get::<_, String>(0)) {
            for ts_str in rows.flatten() {
                if let Ok(dt) = DateTime::parse_from_rfc3339(&ts_str) {
                    let age_secs = (now - dt.with_timezone(&Utc)).num_seconds();
                    if age_secs >= 0 {
                        if age_secs < 60 {
                            last_minute += 1;
                        }
                        let bucket_from_right = (age_secs / BUCKET_SECS) as usize;
                        if bucket_from_right < BUCKETS {
                            let idx = BUCKETS - 1 - bucket_from_right;
                            series[idx] = series[idx].saturating_add(1);
                        }
                    }
                }
            }
        }
    }

    (series, last_minute)
}

fn normalize_status(raw: &str, pending_count: usize, server_online: bool) -> String {
    if pending_count > 0 {
        return "waiting".to_string();
    }
    match raw.to_ascii_lowercase().as_str() {
        "running" | "preparing" | "starting" | "queued" => {
            if server_online {
                "running".to_string()
            } else {
                "idle".to_string()
            }
        }
        "waiting" => "waiting".to_string(),
        "completed" => "completed".to_string(),
        "failed" => "failed".to_string(),
        "interrupted" | "cancelled" => "interrupted".to_string(),
        _ => "idle".to_string(),
    }
}

pub fn is_working_status(status: &str) -> bool {
    matches!(status, "running" | "preparing" | "starting" | "queued")
}

pub fn thread_sort_rank(t: &ThreadSummary) -> u8 {
    if t.pending_request_count > 0 || t.status == "waiting" {
        0
    } else if is_working_status(&t.status) && !t.is_subagent_thread {
        1
    } else if is_working_status(&t.status) {
        2
    } else if t.status == "failed" {
        3
    } else {
        4
    }
}

fn table_exists(conn: &Connection, table: &str) -> bool {
    conn.query_row(
        "SELECT 1 FROM sqlite_master WHERE type='table' AND name=?1",
        [table],
        |_| Ok(()),
    )
    .is_ok()
}

fn column_exists(conn: &Connection, table: &str, column: &str) -> bool {
    let sql = format!("PRAGMA table_info({table})");
    let Ok(mut stmt) = conn.prepare(&sql) else {
        return false;
    };
    let Ok(rows) = stmt.query_map([], |row| row.get::<_, String>(1)) else {
        return false;
    };
    let found = rows.flatten().any(|name| name == column);
    found
}

fn extract_model_from_json(raw: &str) -> Option<String> {
    let v: serde_json::Value = serde_json::from_str(raw).ok()?;
    v.get("modelSelection")
        .and_then(|ms| ms.get("model"))
        .and_then(|m| m.as_str())
        .map(ToOwned::to_owned)
}

fn extract_branch_from_json(raw: &str) -> Option<String> {
    let v: serde_json::Value = serde_json::from_str(raw).ok()?;
    v.get("branch").and_then(|b| b.as_str()).map(ToOwned::to_owned)
}

/// Only classify a thread as a subagent if `lineage.relationshipToParent` is `"subagent"` or `"delegate"`.
/// Forked user threads / side-chats (`relationshipToParent: "fork"`) have a `parentThreadId` too and MUST NOT be hidden!
fn is_subagent_payload(raw: &str) -> bool {
    let Ok(v) = serde_json::from_str::<serde_json::Value>(raw) else {
        return false;
    };
    v.get("lineage")
        .and_then(|l| l.get("relationshipToParent"))
        .and_then(|r| r.as_str())
        .map(|rel| matches!(rel.to_ascii_lowercase().as_str(), "subagent" | "delegate"))
        .unwrap_or(false)
}

#[cfg(windows)]
fn is_pid_alive(pid: u32) -> bool {
    use windows::Win32::Foundation::{CloseHandle, STILL_ACTIVE};
    use windows::Win32::System::Threading::{
        GetExitCodeProcess, OpenProcess, PROCESS_QUERY_LIMITED_INFORMATION,
    };
    unsafe {
        let Ok(handle) = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid) else {
            return false;
        };
        let mut exit_code: u32 = 0;
        let ok = GetExitCodeProcess(handle, &mut exit_code).is_ok();
        let _ = CloseHandle(handle);
        ok && exit_code == STILL_ACTIVE.0 as u32
    }
}

#[cfg(unix)]
fn is_pid_alive(pid: u32) -> bool {
    // Check /proc on Linux or send signal 0 via `kill -0` on macOS/Unix without needing libc crate
    if std::path::Path::new(&format!("/proc/{pid}")).exists() {
        return true;
    }
    std::process::Command::new("kill")
        .args(["-0", &pid.to_string()])
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .status()
        .map(|s| s.success())
        .unwrap_or(false)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_v2_schema_working_attention_subagents_and_sparkline() {
        let conn = Connection::open_in_memory().unwrap();
        let now = Utc::now().to_rfc3339();

        conn.execute_batch(
            "
            CREATE TABLE projection_projects (
                project_id TEXT PRIMARY KEY,
                title TEXT,
                workspace_root TEXT
            );
            CREATE TABLE orchestration_v2_projection_threads (
                thread_id TEXT PRIMARY KEY,
                project_id TEXT,
                title TEXT,
                default_provider TEXT,
                updated_at TEXT,
                archived_at TEXT,
                deleted_at TEXT,
                payload_json TEXT
            );
            CREATE TABLE orchestration_v2_projection_runs (
                run_id TEXT PRIMARY KEY,
                thread_id TEXT,
                ordinal INTEGER,
                provider TEXT,
                status TEXT,
                requested_at TEXT,
                completed_at TEXT,
                payload_json TEXT
            );
            CREATE TABLE orchestration_v2_projection_runtime_requests (
                runtime_request_id TEXT PRIMARY KEY,
                thread_id TEXT,
                kind TEXT,
                status TEXT,
                resolved_at TEXT
            );
            CREATE TABLE orchestration_v2_projection_subagents (
                subagent_id TEXT PRIMARY KEY,
                thread_id TEXT,
                status TEXT,
                completed_at TEXT
            );
            CREATE TABLE orchestration_v2_projection_turn_items (
                turn_item_id TEXT PRIMARY KEY,
                updated_at TEXT
            );
            CREATE TABLE workflow_runs (
                run_id TEXT PRIMARY KEY,
                status TEXT,
                ended_at TEXT
            );
            CREATE TABLE peer_environment_links (
                environment_id TEXT PRIMARY KEY,
                label TEXT,
                urls_json TEXT,
                linked_at TEXT,
                last_reached_at TEXT,
                last_error TEXT
            );
            ",
        )
        .unwrap();

        conn.execute(
            "INSERT INTO projection_projects VALUES ('p1', 't3-monitor', '/work/t3-monitor')",
            [],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO orchestration_v2_projection_threads VALUES ('t1', 'p1', 'Build HUD', 'antigravity', ?1, NULL, NULL, '{\"branch\":\"main\",\"modelSelection\":{\"model\":\"gemini-4-neon\"}}')",
            [&now],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO orchestration_v2_projection_threads VALUES ('t2', 'p1', 'Approve deploy', 'claude', ?1, NULL, NULL, '{\"branch\":\"release\"}')",
            [&now],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO orchestration_v2_projection_runs VALUES ('r1', 't1', 1, 'antigravity', 'running', ?1, NULL, '{\"modelSelection\":{\"model\":\"gemini-4-neon\"}}')",
            [&now],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO orchestration_v2_projection_runs VALUES ('r2', 't2', 1, 'claude', 'running', ?1, NULL, '{}')",
            [&now],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO orchestration_v2_projection_runtime_requests VALUES ('req1', 't2', 'approval', 'pending', NULL)",
            [],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO orchestration_v2_projection_subagents VALUES ('sub1', 't1', 'running', NULL)",
            [],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO orchestration_v2_projection_turn_items VALUES ('item1', ?1), ('item2', ?1)",
            [&now],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO workflow_runs VALUES ('wf1', 'running', NULL)",
            [],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO peer_environment_links VALUES ('oci-1', 't3-code-connector', '[\"https://example.t3coderelay.com\"]', ?1, ?1, NULL)",
            [&now],
        )
        .unwrap();

        let snap = read_from_connection(&conn, true).unwrap();
        assert!(snap.server_online);
        assert_eq!(snap.working_count, 1); // t1 running, t2 waiting on approval
        assert_eq!(snap.attention_count, 1);
        assert_eq!(snap.subagent_active_count, 1);
        assert_eq!(snap.workflow_active_count, 1);
        assert_eq!(snap.events_per_minute, 2);
        assert_eq!(snap.activity_series[29], 2);
        assert_eq!(snap.environments.len(), 2);
        assert_eq!(snap.threads[0].thread_id, "t2"); // attention sorts first
        assert_eq!(snap.threads[1].thread_id, "t1");
        assert_eq!(snap.threads[1].model.as_deref(), Some("gemini-4-neon"));
    }

    #[test]
    fn forked_side_chat_threads_are_not_misclassified_as_subagents() {
        let fork_payload = r#"{"lineage":{"parentThreadId":"root-1","relationshipToParent":"fork","sideChat":true}}"#;
        let subagent_payload = r#"{"lineage":{"parentThreadId":"root-1","relationshipToParent":"subagent"}}"#;
        assert!(!is_subagent_payload(fork_payload));
        assert!(is_subagent_payload(subagent_payload));
    }
}

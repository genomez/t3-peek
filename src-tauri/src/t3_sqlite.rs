use crate::types::{EnvironmentSummary, MonitorSnapshot, ThreadSummary};
use chrono::{DateTime, Duration, Local, NaiveDate, TimeZone, Utc};
use rusqlite::{Connection, OpenFlags};
use serde::Deserialize;
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{Duration as StdDuration, Instant, SystemTime};

const SPARKLINE_BUCKETS: usize = 30;
const SPARKLINE_BUCKET_SECS: i64 = 5;
const SPARKLINE_WINDOW_SECS: i64 = (SPARKLINE_BUCKETS as i64) * SPARKLINE_BUCKET_SECS;

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ServerRuntimeFile {
    pid: Option<u32>,
    server_version: Option<String>,
    started_at: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ModelSelectionPayload {
    model: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ThreadLineagePayload {
    relationship_to_parent: Option<String>,
}

#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ThreadPayload {
    branch: Option<String>,
    model_selection: Option<ModelSelectionPayload>,
    lineage: Option<ThreadLineagePayload>,
}

#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RunPayload {
    model_selection: Option<ModelSelectionPayload>,
}

#[derive(Debug, Clone, Copy, Default)]
struct SchemaFlags {
    has_runtime_requests: bool,
    has_subagents: bool,
    has_workflow_runs: bool,
    has_runs: bool,
    has_threads: bool,
    has_projects: bool,
    has_turn_items: bool,
    has_turn_items_thread_id: bool,
    has_peer_links: bool,
    peer_links_has_expires_at: bool,
}

impl SchemaFlags {
    fn inspect(conn: &Connection) -> Self {
        let has_turn_items = table_exists(conn, "orchestration_v2_projection_turn_items");
        let has_peer_links = table_exists(conn, "peer_environment_links");
        Self {
            has_runtime_requests: table_exists(
                conn,
                "orchestration_v2_projection_runtime_requests",
            ),
            has_subagents: table_exists(conn, "orchestration_v2_projection_subagents"),
            has_workflow_runs: table_exists(conn, "workflow_runs"),
            has_runs: table_exists(conn, "orchestration_v2_projection_runs"),
            has_threads: table_exists(conn, "orchestration_v2_projection_threads"),
            has_projects: table_exists(conn, "projection_projects"),
            has_turn_items,
            has_turn_items_thread_id: has_turn_items
                && column_exists(conn, "orchestration_v2_projection_turn_items", "thread_id"),
            has_peer_links,
            peer_links_has_expires_at: has_peer_links
                && column_exists(conn, "peer_environment_links", "expires_at"),
        }
    }
}

/// Persistent read-only SQLite reader that reuses a single connection across polling ticks,
/// caches schema introspection (`PRAGMA schema_version`), and skips SQL queries on idle ticks
/// via `PRAGMA data_version` while still advancing the 150-second sliding activity sparkline.
#[derive(Default)]
pub struct LocalSqliteReader {
    db_path: Option<PathBuf>,
    conn: Option<Connection>,
    schema_version: Option<i64>,
    schema: SchemaFlags,
    last_data_version: Option<i64>,
    last_server_online: Option<bool>,
    last_local_date: Option<NaiveDate>,
    last_full_read: Option<Instant>,
    cached_snapshot: Option<MonitorSnapshot>,
    cached_sparkline_ts: Vec<DateTime<Utc>>,
    runtime_path: Option<PathBuf>,
    runtime_stamp: Option<(SystemTime, u64)>,
    cached_runtime: Option<ServerRuntimeFile>,
}

impl LocalSqliteReader {
    pub fn read_local_snapshot(&mut self, override_dir: Option<&str>) -> MonitorSnapshot {
        let data_dir = resolve_t3_userdata_dir(override_dir);
        let now = Utc::now();
        let data_dir_str = data_dir.to_string_lossy().to_string();

        // 1. Check server-runtime.json (cached by file mtime+size) and PID liveness
        let runtime = self.read_runtime_file(&data_dir.join("server-runtime.json"));
        let server_version = runtime.as_ref().and_then(|r| r.server_version.clone());
        let server_started_at = runtime.as_ref().and_then(|r| r.started_at.clone());
        let server_online = runtime
            .as_ref()
            .and_then(|r| r.pid)
            .map(is_pid_alive)
            .unwrap_or(false);

        let db_path = data_dir.join("statev2.sqlite");
        if !db_path.exists() {
            self.reset_connection();
            let mut snapshot = MonitorSnapshot {
                generated_at: now.to_rfc3339(),
                server_online,
                server_version,
                server_started_at,
                data_dir: data_dir_str,
                ..MonitorSnapshot::default()
            };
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
                last_error: Some(format!(
                    "T3 Code database not found at {}",
                    db_path.display()
                )),
            });
            return snapshot;
        }

        if let Err(err) = self.ensure_connection(&db_path) {
            let mut snapshot = MonitorSnapshot {
                generated_at: now.to_rfc3339(),
                server_online,
                server_version,
                server_started_at,
                data_dir: data_dir_str,
                ..MonitorSnapshot::default()
            };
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
            return snapshot;
        }

        let local_date = Local::now().date_naive();
        let versions = self
            .conn
            .as_ref()
            .and_then(|c| query_db_versions(c).ok());

        let Some((data_version, schema_version)) = versions else {
            // Connection went stale (e.g. database file replaced); reopen once.
            self.reset_connection();
            if let Err(err) = self.ensure_connection(&db_path) {
                let mut snapshot = MonitorSnapshot {
                    generated_at: now.to_rfc3339(),
                    server_online,
                    server_version,
                    server_started_at,
                    data_dir: data_dir_str,
                    ..MonitorSnapshot::default()
                };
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
                return snapshot;
            }
            return self.perform_full_read(
                now,
                local_date,
                data_dir_str,
                server_online,
                server_version,
                server_started_at,
            );
        };

        // Refresh cached schema flags only when schema_version changes
        if self.schema_version != Some(schema_version) {
            if let Some(conn) = self.conn.as_ref() {
                self.schema = SchemaFlags::inspect(conn);
                self.schema_version = Some(schema_version);
                self.last_data_version = None;
            }
        }

        // Fast path: if SQLite data_version, server liveness, and calendar day are unchanged
        // (and we refreshed within the last 60s so 24h rolling counters stay fresh), skip all SQL
        // and only re-bucket the in-memory 150s sparkline timestamps against `now`.
        let cache_fresh = self.last_data_version == Some(data_version)
            && self.last_server_online == Some(server_online)
            && self.last_local_date == Some(local_date)
            && self
                .last_full_read
                .is_some_and(|t| t.elapsed() < StdDuration::from_secs(60));

        if cache_fresh {
            if let Some(mut snap) = self.cached_snapshot.clone() {
                let cutoff = now - Duration::seconds(SPARKLINE_WINDOW_SECS);
                self.cached_sparkline_ts.retain(|ts| *ts >= cutoff);
                let (series, epm) = bucket_activity_timestamps(&self.cached_sparkline_ts, now);
                let now_str = now.to_rfc3339();
                snap.generated_at = now_str.clone();
                snap.server_version = server_version;
                snap.server_started_at = server_started_at;
                snap.data_dir = data_dir_str;
                snap.activity_series = series;
                snap.events_per_minute = epm;
                if let Some(local_env) = snap.environments.iter_mut().find(|e| e.kind == "local") {
                    local_env.last_updated_at = Some(now_str);
                }
                return snap;
            }
        }

        let snap = self.perform_full_read(
            now,
            local_date,
            data_dir_str,
            server_online,
            server_version,
            server_started_at,
        );
        self.last_data_version = Some(data_version);
        snap
    }

    /// Borrows the persistent read-only SQLite connection if it is currently open for `data_dir`.
    pub fn connection_for_dir(&self, data_dir: &Path) -> Option<&Connection> {
        let expected = data_dir.join("statev2.sqlite");
        if self.db_path.as_deref() == Some(expected.as_path()) {
            self.conn.as_ref()
        } else {
            None
        }
    }

    fn perform_full_read(
        &mut self,
        now: DateTime<Utc>,
        local_date: NaiveDate,
        data_dir_str: String,
        server_online: bool,
        server_version: Option<String>,
        server_started_at: Option<String>,
    ) -> MonitorSnapshot {
        let Some(conn) = self.conn.as_ref() else {
            return MonitorSnapshot {
                generated_at: now.to_rfc3339(),
                server_online,
                server_version,
                server_started_at,
                data_dir: data_dir_str,
                ..MonitorSnapshot::default()
            };
        };

        match read_from_connection_with_schema(conn, server_online, now, &self.schema) {
            Ok((mut parsed, sparkline_ts)) => {
                parsed.server_version = server_version;
                parsed.server_started_at = server_started_at;
                parsed.data_dir = data_dir_str;
                self.cached_sparkline_ts = sparkline_ts;
                self.cached_snapshot = Some(parsed.clone());
                self.last_server_online = Some(server_online);
                self.last_local_date = Some(local_date);
                self.last_full_read = Some(Instant::now());
                parsed
            }
            Err(err) => {
                self.reset_connection();
                let mut snapshot = MonitorSnapshot {
                    generated_at: now.to_rfc3339(),
                    server_online,
                    server_version,
                    server_started_at,
                    data_dir: data_dir_str,
                    ..MonitorSnapshot::default()
                };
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

    fn ensure_connection(&mut self, db_path: &Path) -> Result<(), String> {
        if self.conn.is_some() && self.db_path.as_deref() == Some(db_path) {
            return Ok(());
        }
        self.reset_connection();
        let conn = Connection::open_with_flags(
            db_path,
            OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_NO_MUTEX,
        )
        .map_err(|e| format!("Could not open statev2.sqlite: {e}"))?;
        let _ = conn.busy_timeout(StdDuration::from_millis(300));
        let schema = SchemaFlags::inspect(&conn);
        let schema_version = query_db_versions(&conn).ok().map(|(_, sv)| sv);
        self.db_path = Some(db_path.to_path_buf());
        self.conn = Some(conn);
        self.schema = schema;
        self.schema_version = schema_version;
        Ok(())
    }

    fn reset_connection(&mut self) {
        self.conn = None;
        self.db_path = None;
        self.schema_version = None;
        self.last_data_version = None;
        self.last_full_read = None;
        self.cached_snapshot = None;
        self.cached_sparkline_ts.clear();
    }

    fn read_runtime_file(&mut self, runtime_path: &Path) -> Option<ServerRuntimeFile> {
        let meta = fs::metadata(runtime_path).ok()?;
        let mtime = meta.modified().ok()?;
        let stamp = (mtime, meta.len());
        if self.runtime_path.as_deref() == Some(runtime_path) && self.runtime_stamp == Some(stamp) {
            return self.cached_runtime.clone();
        }
        let raw = fs::read_to_string(runtime_path).ok()?;
        let parsed = serde_json::from_str::<ServerRuntimeFile>(&raw).ok();
        self.runtime_path = Some(runtime_path.to_path_buf());
        self.runtime_stamp = Some(stamp);
        self.cached_runtime = parsed.clone();
        parsed
    }
}

fn query_db_versions(conn: &Connection) -> rusqlite::Result<(i64, i64)> {
    let data_version: i64 = conn.pragma_query_value(None, "data_version", |r| r.get(0))?;
    let schema_version: i64 = conn.pragma_query_value(None, "schema_version", |r| r.get(0))?;
    Ok((data_version, schema_version))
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

#[allow(dead_code)]
pub fn read_local_snapshot(override_dir: Option<&str>) -> MonitorSnapshot {
    let mut reader = LocalSqliteReader::default();
    reader.read_local_snapshot(override_dir)
}

#[allow(dead_code)]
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
    let schema = SchemaFlags::inspect(conn);
    let (snapshot, _) = read_from_connection_with_schema(conn, server_online, Utc::now(), &schema)?;
    Ok(snapshot)
}

fn read_from_connection_with_schema(
    conn: &Connection,
    server_online: bool,
    now: DateTime<Utc>,
    schema: &SchemaFlags,
) -> Result<(MonitorSnapshot, Vec<DateTime<Utc>>), String> {
    let mut snapshot = MonitorSnapshot {
        generated_at: now.to_rfc3339(),
        server_online,
        ..MonitorSnapshot::default()
    };

    // Pending runtime requests (approvals / user input) grouped by thread_id
    let mut pending_by_thread: HashMap<String, (usize, Option<String>)> = HashMap::new();
    if schema.has_runtime_requests {
        if let Ok(mut stmt) = conn.prepare_cached(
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
    if schema.has_subagents {
        if let Ok(mut stmt) = conn.prepare_cached(
            "SELECT thread_id FROM orchestration_v2_projection_subagents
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
    if schema.has_workflow_runs {
        if let Ok(mut stmt) = conn.prepare_cached(
            "SELECT COUNT(*) FROM workflow_runs
             WHERE ended_at IS NULL AND lower(status) IN ('running', 'waiting', 'starting', 'queued')",
        ) {
            if let Ok(count) = stmt.query_row([], |r| r.get::<_, i64>(0)) {
                workflow_active_count = count.max(0) as usize;
            }
        }
    }

    // Completed today & failed recent stats in a single pass over runs
    let mut completed_today_count = 0usize;
    let mut failed_recent_count = 0usize;
    let day_start = Local::now()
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
    let recent_cutoff = (now - Duration::hours(24)).to_rfc3339();

    if schema.has_runs {
        if let Ok(mut stmt) = conn.prepare_cached(
            "SELECT
               COALESCE(SUM(CASE WHEN status = 'completed' AND completed_at >= ?1 THEN 1 ELSE 0 END), 0),
               COALESCE(SUM(CASE WHEN status = 'failed' AND COALESCE(completed_at, requested_at) >= ?2 THEN 1 ELSE 0 END), 0)
             FROM orchestration_v2_projection_runs",
        ) {
            if let Ok((comp, fail)) =
                stmt.query_row([&day_start, &recent_cutoff], |r| {
                    Ok((r.get::<_, i64>(0)?, r.get::<_, i64>(1)?))
                })
            {
                completed_today_count = comp.max(0) as usize;
                failed_recent_count = fail.max(0) as usize;
            }
        }
    }

    // Top 40 threads joined with projects and ONLY those threads' latest run
    // (uses partial recovery index for active threads + active_shell_idx for recent threads).
    let mut threads: Vec<ThreadSummary> = Vec::new();
    if schema.has_threads {
        let sql = match (schema.has_runs, schema.has_projects) {
            (true, true) => {
                "WITH top_threads AS (
                   SELECT t.thread_id, 0 AS active_rank, t.updated_at
                   FROM orchestration_v2_projection_threads t
                   WHERE t.deleted_at IS NULL AND t.archived_at IS NULL
                     AND t.thread_id NOT LIKE 'thread:subagent:%'
                     AND t.thread_id IN (
                       SELECT DISTINCT r.thread_id
                       FROM orchestration_v2_projection_runs r
                       WHERE r.status IN ('queued', 'preparing', 'starting', 'running', 'waiting')
                         AND r.ordinal = (
                           SELECT MAX(r2.ordinal)
                           FROM orchestration_v2_projection_runs r2
                           WHERE r2.thread_id = r.thread_id
                         )
                     )
                   UNION ALL
                   SELECT thread_id, 1 AS active_rank, updated_at
                   FROM (
                     SELECT thread_id, updated_at
                     FROM orchestration_v2_projection_threads
                     WHERE deleted_at IS NULL AND archived_at IS NULL
                       AND thread_id NOT LIKE 'thread:subagent:%'
                     ORDER BY updated_at DESC
                     LIMIT 40
                   )
                 ),
                 dedup AS (
                   SELECT thread_id, MIN(active_rank) AS active_rank, MAX(updated_at) AS updated_at
                   FROM top_threads
                   GROUP BY thread_id
                   ORDER BY active_rank, updated_at DESC
                   LIMIT 40
                 )
                 SELECT t.thread_id, t.project_id, COALESCE(p.title, 'Workspace'), p.workspace_root,
                        t.title, t.default_provider, t.updated_at, t.payload_json,
                        r.run_id, r.status, r.provider, r.requested_at, r.payload_json
                 FROM dedup d
                 INNER JOIN orchestration_v2_projection_threads t ON t.thread_id = d.thread_id
                 LEFT JOIN projection_projects p ON p.project_id = t.project_id
                 LEFT JOIN orchestration_v2_projection_runs r
                   ON r.thread_id = t.thread_id
                  AND r.ordinal = (
                    SELECT MAX(r2.ordinal)
                    FROM orchestration_v2_projection_runs r2
                    WHERE r2.thread_id = t.thread_id
                  )
                 ORDER BY d.active_rank, d.updated_at DESC"
            }
            (true, false) => {
                "WITH top_threads AS (
                   SELECT t.thread_id, 0 AS active_rank, t.updated_at
                   FROM orchestration_v2_projection_threads t
                   WHERE t.deleted_at IS NULL AND t.archived_at IS NULL
                     AND t.thread_id NOT LIKE 'thread:subagent:%'
                     AND t.thread_id IN (
                       SELECT DISTINCT r.thread_id
                       FROM orchestration_v2_projection_runs r
                       WHERE r.status IN ('queued', 'preparing', 'starting', 'running', 'waiting')
                         AND r.ordinal = (
                           SELECT MAX(r2.ordinal)
                           FROM orchestration_v2_projection_runs r2
                           WHERE r2.thread_id = r.thread_id
                         )
                     )
                   UNION ALL
                   SELECT thread_id, 1 AS active_rank, updated_at
                   FROM (
                     SELECT thread_id, updated_at
                     FROM orchestration_v2_projection_threads
                     WHERE deleted_at IS NULL AND archived_at IS NULL
                       AND thread_id NOT LIKE 'thread:subagent:%'
                     ORDER BY updated_at DESC
                     LIMIT 40
                   )
                 ),
                 dedup AS (
                   SELECT thread_id, MIN(active_rank) AS active_rank, MAX(updated_at) AS updated_at
                   FROM top_threads
                   GROUP BY thread_id
                   ORDER BY active_rank, updated_at DESC
                   LIMIT 40
                 )
                 SELECT t.thread_id, t.project_id, 'Workspace', NULL,
                        t.title, t.default_provider, t.updated_at, t.payload_json,
                        r.run_id, r.status, r.provider, r.requested_at, r.payload_json
                 FROM dedup d
                 INNER JOIN orchestration_v2_projection_threads t ON t.thread_id = d.thread_id
                 LEFT JOIN orchestration_v2_projection_runs r
                   ON r.thread_id = t.thread_id
                  AND r.ordinal = (
                    SELECT MAX(r2.ordinal)
                    FROM orchestration_v2_projection_runs r2
                    WHERE r2.thread_id = t.thread_id
                  )
                 ORDER BY d.active_rank, d.updated_at DESC"
            }
            (false, true) => {
                "SELECT t.thread_id, t.project_id, COALESCE(p.title, 'Workspace'), p.workspace_root,
                        t.title, t.default_provider, t.updated_at, t.payload_json,
                        NULL, NULL, NULL, NULL, NULL
                 FROM orchestration_v2_projection_threads t
                 LEFT JOIN projection_projects p ON p.project_id = t.project_id
                 WHERE t.deleted_at IS NULL AND t.archived_at IS NULL
                   AND t.thread_id NOT LIKE 'thread:subagent:%'
                 ORDER BY t.updated_at DESC
                 LIMIT 40"
            }
            (false, false) => {
                "SELECT t.thread_id, t.project_id, 'Workspace', NULL,
                        t.title, t.default_provider, t.updated_at, t.payload_json,
                        NULL, NULL, NULL, NULL, NULL
                 FROM orchestration_v2_projection_threads t
                 WHERE t.deleted_at IS NULL AND t.archived_at IS NULL
                   AND t.thread_id NOT LIKE 'thread:subagent:%'
                 ORDER BY t.updated_at DESC
                 LIMIT 40"
            }
        };

        if let Ok(mut stmt) = conn.prepare_cached(sql) {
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
                    row.get::<_, Option<String>>(8)?,
                    row.get::<_, Option<String>>(9)?,
                    row.get::<_, Option<String>>(10)?,
                    row.get::<_, Option<String>>(11)?,
                    row.get::<_, Option<String>>(12)?,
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
                    thread_payload_json,
                    run_id,
                    run_status,
                    run_provider,
                    run_requested_at,
                    run_payload_json,
                ) in rows.flatten()
                {
                    let parsed_thread = thread_payload_json
                        .as_deref()
                        .and_then(|raw| serde_json::from_str::<ThreadPayload>(raw).ok())
                        .unwrap_or_default();
                    let is_subagent_thread = thread_id.starts_with("thread:subagent:")
                        || parsed_thread
                            .lineage
                            .as_ref()
                            .and_then(|l| l.relationship_to_parent.as_deref())
                            .map(|rel| {
                                matches!(rel.to_ascii_lowercase().as_str(), "subagent" | "delegate")
                            })
                            .unwrap_or(false);
                    let branch = parsed_thread.branch;
                    let thread_model = parsed_thread.model_selection.and_then(|ms| ms.model);
                    let run_model = run_payload_json
                        .as_deref()
                        .and_then(|raw| serde_json::from_str::<RunPayload>(raw).ok())
                        .and_then(|rp| rp.model_selection)
                        .and_then(|ms| ms.model);

                    let (pending_count, pending_kind) = pending_by_thread
                        .get(&thread_id)
                        .cloned()
                        .unwrap_or((0, None));
                    let active_subagents = active_subagents_by_thread
                        .get(&thread_id)
                        .copied()
                        .unwrap_or(0);

                    let raw_status = run_status.as_deref().unwrap_or("idle");
                    let normalized_status =
                        normalize_status(raw_status, pending_count, server_online);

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
                        provider: run_provider.or(default_provider),
                        model: run_model.or(thread_model),
                        branch,
                        active_run_id: run_id,
                        started_at: run_requested_at,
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
    let sparkline_ts = read_activity_timestamps(conn, now, schema);
    let (activity_series, events_per_minute) = bucket_activity_timestamps(&sparkline_ts, now);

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

    if schema.has_peer_links {
        let peer_sql = if schema.peer_links_has_expires_at {
            "SELECT environment_id, label, urls_json, last_reached_at, last_error, expires_at
             FROM peer_environment_links
             ORDER BY linked_at DESC"
        } else {
            "SELECT environment_id, label, urls_json, last_reached_at, last_error, NULL
             FROM peer_environment_links
             ORDER BY linked_at DESC"
        };
        if let Ok(mut stmt) = conn.prepare_cached(peer_sql) {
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
    Ok((snapshot, sparkline_ts))
}

fn read_activity_timestamps(
    conn: &Connection,
    now: DateTime<Utc>,
    schema: &SchemaFlags,
) -> Vec<DateTime<Utc>> {
    if !schema.has_turn_items {
        return Vec::new();
    }

    let window_start = (now - Duration::seconds(SPARKLINE_WINDOW_SECS)).to_rfc3339();
    let mut timestamps = Vec::new();

    // Drive from `orchestration_v2_projection_threads` via CROSS JOIN so SQLite probes the
    // indexed `(thread_id, ...)` B-tree on `turn_items` instead of full-scanning 50+ MB of
    // inline `payload_json` blobs on every poll tick.
    if schema.has_threads && schema.has_turn_items_thread_id {
        if let Ok(mut stmt) = conn.prepare_cached(
            "SELECT ti.updated_at
             FROM orchestration_v2_projection_threads t
             CROSS JOIN orchestration_v2_projection_turn_items ti
             WHERE t.updated_at >= ?1
               AND ti.thread_id = t.thread_id
               AND ti.updated_at >= ?1
             ORDER BY ti.updated_at DESC
             LIMIT 600",
        ) {
            if let Ok(rows) = stmt.query_map([&window_start], |row| row.get::<_, String>(0)) {
                for ts_str in rows.flatten() {
                    if let Ok(dt) = DateTime::parse_from_rfc3339(&ts_str) {
                        timestamps.push(dt.with_timezone(&Utc));
                    }
                }
            }
        }
    } else if let Ok(mut stmt) = conn.prepare_cached(
        "SELECT updated_at FROM orchestration_v2_projection_turn_items
         WHERE updated_at >= ?1
         ORDER BY updated_at DESC
         LIMIT 600",
    ) {
        if let Ok(rows) = stmt.query_map([&window_start], |row| row.get::<_, String>(0)) {
            for ts_str in rows.flatten() {
                if let Ok(dt) = DateTime::parse_from_rfc3339(&ts_str) {
                    timestamps.push(dt.with_timezone(&Utc));
                }
            }
        }
    }

    timestamps
}

fn bucket_activity_timestamps(
    timestamps: &[DateTime<Utc>],
    now: DateTime<Utc>,
) -> (Vec<u32>, u32) {
    let mut series = vec![0u32; SPARKLINE_BUCKETS];
    let mut last_minute = 0u32;

    for dt in timestamps {
        let age_secs = (now - *dt).num_seconds();
        if age_secs >= 0 {
            if age_secs < 60 {
                last_minute += 1;
            }
            let bucket_from_right = (age_secs / SPARKLINE_BUCKET_SECS) as usize;
            if bucket_from_right < SPARKLINE_BUCKETS {
                let idx = SPARKLINE_BUCKETS - 1 - bucket_from_right;
                series[idx] = series[idx].saturating_add(1);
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

/// Only classify a thread as a subagent if `lineage.relationshipToParent` is `"subagent"` or `"delegate"`.
/// Forked user threads / side-chats (`relationshipToParent: "fork"`) have a `parentThreadId` too and MUST NOT be hidden!
#[cfg(test)]
fn is_subagent_payload(raw: &str) -> bool {
    serde_json::from_str::<ThreadPayload>(raw)
        .ok()
        .and_then(|p| p.lineage)
        .and_then(|l| l.relationship_to_parent)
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

    #[test]
    fn indexed_sparkline_and_persistent_reader_detect_writes() {
        let tmp = std::env::temp_dir().join(format!(
            "t3-peek-sqlite-reader-test-{}",
            std::process::id()
        ));
        let _ = fs::remove_dir_all(&tmp);
        fs::create_dir_all(&tmp).unwrap();

        let db_path = tmp.join("statev2.sqlite");
        let writer = Connection::open(&db_path).unwrap();
        let now = Utc::now().to_rfc3339();
        let old = (Utc::now() - Duration::hours(2)).to_rfc3339();

        writer
            .execute_batch(
                "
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
                CREATE TABLE orchestration_v2_projection_turn_items (
                    turn_item_id TEXT PRIMARY KEY,
                    thread_id TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                );
                CREATE INDEX idx_ti_thread ON orchestration_v2_projection_turn_items(thread_id);
                ",
            )
            .unwrap();

        writer
            .execute(
                "INSERT INTO orchestration_v2_projection_threads VALUES ('t1', 'p1', 'Active', 'antigravity', ?1, NULL, NULL, '{}')",
                [&now],
            )
            .unwrap();
        writer
            .execute(
                "INSERT INTO orchestration_v2_projection_threads VALUES ('t-old', 'p1', 'Old', 'antigravity', ?1, NULL, NULL, '{}')",
                [&old],
            )
            .unwrap();
        writer
            .execute(
                "INSERT INTO orchestration_v2_projection_turn_items VALUES ('i1', 't1', ?1), ('i2', 't-old', ?2)",
                [&now, &old],
            )
            .unwrap();

        let dir_str = tmp.to_string_lossy().to_string();
        let mut reader = LocalSqliteReader::default();

        // First read populates cache and uses indexed CROSS JOIN sparkline
        let snap1 = reader.read_local_snapshot(Some(&dir_str));
        assert_eq!(snap1.events_per_minute, 1);
        assert_eq!(snap1.activity_series[29], 1);
        assert_eq!(snap1.threads.len(), 2);

        // Second read with no DB writes hits PRAGMA data_version fast path
        let snap2 = reader.read_local_snapshot(Some(&dir_str));
        assert!(snap1.same_content(&snap2));

        // External write bumps PRAGMA data_version and is observed on next read
        writer
            .execute(
                "INSERT INTO orchestration_v2_projection_turn_items VALUES ('i3', 't1', ?1)",
                [&now],
            )
            .unwrap();
        let snap3 = reader.read_local_snapshot(Some(&dir_str));
        assert_eq!(snap3.events_per_minute, 2);
        assert_eq!(snap3.activity_series[29], 2);

        drop(reader);
        drop(writer);
        let _ = fs::remove_dir_all(&tmp);
    }
}

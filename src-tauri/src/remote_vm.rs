use crate::types::{EnvironmentSummary, RemoteTestResult, RemoteVmConfig, ThreadSummary};
use chrono::Utc;
use serde::Deserialize;
use std::collections::{HashMap, HashSet};
use std::fs;
use std::time::{Duration, Instant};
use tokio::process::Command;

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x08000000;

#[derive(Debug, Clone)]
pub struct CachedRemoteResult {
    pub fetched_at: Instant,
    pub env_summary: EnvironmentSummary,
    pub threads: Vec<ThreadSummary>,
    pub subagent_active_count: usize,
    pub workflow_active_count: usize,
}

#[derive(Default)]
pub struct RemoteVmCache {
    pub entries: HashMap<String, CachedRemoteResult>,
}

#[derive(Clone, Copy)]
enum HostKeyChecking {
    AcceptNew,
    Strict,
}

impl HostKeyChecking {
    fn ssh_option(self) -> &'static str {
        match self {
            Self::AcceptNew => "StrictHostKeyChecking=accept-new",
            Self::Strict => "StrictHostKeyChecking=yes",
        }
    }
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct CliLinkedEnvironment {
    environment_id: String,
    label: String,
    #[serde(default)]
    urls: Vec<String>,
    status: Option<String>,
    last_reached_at: Option<String>,
    last_error: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RemoteProbePayload {
    server_online: bool,
    #[serde(default)]
    working_count: usize,
    #[serde(default)]
    attention_count: usize,
    #[serde(default)]
    subagent_active_count: usize,
    #[serde(default)]
    workflow_active_count: usize,
    #[serde(default)]
    threads: Vec<RemoteThreadRaw>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RemoteThreadRaw {
    thread_id: String,
    project_id: Option<String>,
    project_title: String,
    workspace_root: Option<String>,
    title: String,
    status: String,
    provider: Option<String>,
    model: Option<String>,
    branch: Option<String>,
    active_run_id: Option<String>,
    started_at: Option<String>,
    updated_at: String,
    #[serde(default)]
    pending_request_count: usize,
    pending_request_kind: Option<String>,
    #[serde(default)]
    active_subagents: usize,
    #[serde(default)]
    is_subagent_thread: bool,
}

/// Resolves the `t3` CLI binary path cleanly even when launched as a macOS GUI `.app` bundle
/// where login shell paths (`/opt/homebrew/bin`, `/usr/local/bin`, `~/.local/bin`, etc.) are absent from `$PATH`.
pub fn resolve_t3_cli() -> String {
    if cfg!(windows) {
        return "t3.cmd".to_string();
    }

    let mut candidates: Vec<std::path::PathBuf> = vec![
        std::path::PathBuf::from("/opt/homebrew/bin/t3"),
        std::path::PathBuf::from("/usr/local/bin/t3"),
    ];
    if let Some(home) = dirs::home_dir() {
        candidates.push(home.join(".local/bin/t3"));
        candidates.push(home.join(".bun/bin/t3"));
        candidates.push(home.join(".npm-global/bin/t3"));
        candidates.push(home.join(".volta/bin/t3"));
        candidates.push(home.join(".fnm/current/bin/t3"));
    }

    for path in candidates {
        if path.is_file() {
            return path.to_string_lossy().to_string();
        }
    }

    "t3".to_string()
}

/// Discovers linked T3 Code environments (such as an OCI Cloud VM linked via T3 Connect)
/// using the official `t3 environment list --json` CLI when available.
pub async fn discover_linked_environments() -> Vec<EnvironmentSummary> {
    let cli_bin = resolve_t3_cli();
    let mut cmd = Command::new(&cli_bin);
    cmd.args(["environment", "list", "--json"]);
    #[cfg(windows)]
    cmd.creation_flags(CREATE_NO_WINDOW);

    let Ok(Ok(output)) = tokio::time::timeout(Duration::from_secs(5), cmd.output()).await else {
        return Vec::new();
    };
    if !output.status.success() {
        return Vec::new();
    }
    let Ok(items) = serde_json::from_slice::<Vec<CliLinkedEnvironment>>(&output.stdout) else {
        return Vec::new();
    };

    items
        .into_iter()
        .map(|item| EnvironmentSummary {
            id: item.environment_id,
            label: item.label,
            kind: "linked_peer".to_string(),
            status: item.status.unwrap_or_else(|| "reachable".to_string()),
            url: item.urls.into_iter().next(),
            ssh_host: None,
            working_count: 0,
            attention_count: 0,
            last_updated_at: item.last_reached_at,
            last_error: item.last_error,
        })
        .collect()
}

/// Polls a single remote cloud VM (e.g. Oracle Cloud / OCI VM) over SSH in strictly read-only mode.
pub async fn poll_remote_vm(vm: &RemoteVmConfig) -> CachedRemoteResult {
    poll_vm(vm, HostKeyChecking::AcceptNew).await
}

async fn poll_vm(vm: &RemoteVmConfig, host_keys: HostKeyChecking) -> CachedRemoteResult {
    let now_str = Utc::now().to_rfc3339();
    match execute_ssh_probe(vm, host_keys).await {
        Ok(payload) => {
            let threads: Vec<ThreadSummary> = payload
                .threads
                .into_iter()
                .map(|t| ThreadSummary {
                    thread_id: t.thread_id,
                    project_id: t.project_id,
                    project_title: t.project_title,
                    workspace_root: t.workspace_root,
                    title: t.title,
                    status: t.status,
                    environment_id: vm.id.clone(),
                    environment_label: vm.label.clone(),
                    is_remote: true,
                    provider: t.provider,
                    model: t.model,
                    branch: t.branch,
                    active_run_id: t.active_run_id,
                    started_at: t.started_at,
                    updated_at: t.updated_at,
                    pending_request_count: t.pending_request_count,
                    pending_request_kind: t.pending_request_kind,
                    active_subagents: t.active_subagents,
                    is_subagent_thread: t.is_subagent_thread,
                })
                .collect();

            CachedRemoteResult {
                fetched_at: Instant::now(),
                env_summary: EnvironmentSummary {
                    id: vm.id.clone(),
                    label: vm.label.clone(),
                    kind: "ssh_vm".to_string(),
                    status: if payload.server_online {
                        "online".to_string()
                    } else {
                        "offline".to_string()
                    },
                    url: None,
                    ssh_host: Some(vm.ssh_target.clone()),
                    working_count: payload.working_count,
                    attention_count: payload.attention_count,
                    last_updated_at: Some(now_str),
                    last_error: None,
                },
                threads,
                subagent_active_count: payload.subagent_active_count,
                workflow_active_count: payload.workflow_active_count,
            }
        }
        Err(err) => CachedRemoteResult {
            fetched_at: Instant::now(),
            env_summary: EnvironmentSummary {
                id: vm.id.clone(),
                label: vm.label.clone(),
                kind: "ssh_vm".to_string(),
                status: "error".to_string(),
                url: None,
                ssh_host: Some(vm.ssh_target.clone()),
                working_count: 0,
                attention_count: 0,
                last_updated_at: Some(now_str),
                last_error: Some(err),
            },
            threads: Vec::new(),
            subagent_active_count: 0,
            workflow_active_count: 0,
        },
    }
}

pub async fn test_remote_vm(vm: &RemoteVmConfig) -> RemoteTestResult {
    let start = Instant::now();
    match execute_ssh_probe(vm, HostKeyChecking::AcceptNew).await {
        Ok(payload) => RemoteTestResult {
            ok: true,
            message: if payload.server_online {
                format!(
                    "Connected to {} — T3 server online ({} working, {} threads)",
                    vm.label,
                    payload.working_count,
                    payload.threads.len()
                )
            } else {
                format!(
                    "Connected to {} — database readable (T3 server currently idle/offline, {} threads)",
                    vm.label,
                    payload.threads.len()
                )
            },
            working_count: payload.working_count,
            thread_count: payload.threads.len(),
            latency_ms: start.elapsed().as_millis() as u64,
        },
        Err(err) => RemoteTestResult {
            ok: false,
            message: err,
            working_count: 0,
            thread_count: 0,
            latency_ms: start.elapsed().as_millis() as u64,
        },
    }
}

async fn execute_ssh_probe(
    vm: &RemoteVmConfig,
    host_keys: HostKeyChecking,
) -> Result<RemoteProbePayload, String> {
    let target = vm.ssh_target.trim();
    if target.is_empty() {
        return Err("SSH target cannot be empty".to_string());
    }
    if target.starts_with('-') {
        return Err("Invalid SSH target".to_string());
    }

    let remote_dir = if vm.remote_t3_data_dir.trim().is_empty() {
        "~/.t3/userdata".to_string()
    } else {
        vm.remote_t3_data_dir.trim().to_string()
    };

    // Pass the remote data directory as argv[1] to avoid shell interpolation pitfalls.
    let remote_cmd = format!(
        "python3 -c '{}' {}",
        REMOTE_PY_PROBE,
        shell_single_quote(&remote_dir)
    );

    let mut cmd = Command::new("ssh");
    cmd.args([
        "-o",
        "BatchMode=yes",
        "-o",
        "ConnectTimeout=4",
        "-o",
        host_keys.ssh_option(),
        "-p",
        &vm.ssh_port.to_string(),
    ]);
    if let Some(key) = vm.ssh_key_path.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        cmd.args(["-i", key]);
    }
    cmd.arg(target).arg(remote_cmd);

    #[cfg(windows)]
    cmd.creation_flags(CREATE_NO_WINDOW);

    let output = tokio::time::timeout(Duration::from_secs(7), cmd.output())
        .await
        .map_err(|_| format!("Timed out connecting to {target}"))?
        .map_err(|e| format!("Failed to invoke ssh: {e}"))?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
        return Err(if stderr.is_empty() {
            format!("SSH exited with status {}", output.status)
        } else {
            stderr
        });
    }

    serde_json::from_slice::<RemoteProbePayload>(&output.stdout)
        .map_err(|e| format!("Invalid JSON from remote VM probe: {e}"))
}

fn shell_single_quote(input: &str) -> String {
    format!("'{}'", input.replace('\'', "'\\''"))
}

const REMOTE_PY_PROBE: &str = r#"
import json, os, sqlite3, sys
data_dir = os.path.expanduser(sys.argv[1])
rt_path = os.path.join(data_dir, "server-runtime.json")
server_online = False
if os.path.exists(rt_path):
    try:
        pid = json.load(open(rt_path)).get("pid")
        if pid:
            os.kill(int(pid), 0)
            server_online = True
    except Exception:
        pass
db_path = os.path.join(data_dir, "statev2.sqlite")
if not os.path.exists(db_path):
    print(json.dumps({"serverOnline": server_online, "workingCount": 0, "attentionCount": 0, "subagentActiveCount": 0, "workflowActiveCount": 0, "threads": []}))
    sys.exit(0)
con = sqlite3.connect(f"file:{db_path}?mode=ro", uri=True, timeout=0.5)
con.row_factory = sqlite3.Row
tables = {r[0] for r in con.execute("SELECT name FROM sqlite_master WHERE type=\"table\"")}
pending = {}
if "orchestration_v2_projection_runtime_requests" in tables:
    for r in con.execute("SELECT thread_id, kind FROM orchestration_v2_projection_runtime_requests WHERE resolved_at IS NULL AND status NOT IN (\"resolved\",\"cancelled\",\"expired\",\"completed\",\"rejected\")"):
        c, k = pending.get(r["thread_id"], (0, None))
        pending[r["thread_id"]] = (c + 1, k or r["kind"])
sub_by_t = {}
sub_total = 0
if "orchestration_v2_projection_subagents" in tables:
    for r in con.execute("SELECT thread_id FROM orchestration_v2_projection_subagents WHERE completed_at IS NULL AND lower(status) IN (\"running\",\"working\",\"starting\",\"queued\",\"preparing\",\"active\")"):
        sub_by_t[r["thread_id"]] = sub_by_t.get(r["thread_id"], 0) + 1
        sub_total += 1
wf_total = 0
if "workflow_runs" in tables:
    wf_total = con.execute("SELECT COUNT(*) FROM workflow_runs WHERE ended_at IS NULL AND lower(status) IN (\"running\",\"waiting\",\"starting\",\"queued\")").fetchone()[0]
latest_run = {}
if "orchestration_v2_projection_runs" in tables:
    for r in con.execute("SELECT r.thread_id, r.run_id, r.status, r.provider, r.requested_at, r.payload_json FROM orchestration_v2_projection_runs r INNER JOIN (SELECT thread_id, MAX(ordinal) mo FROM orchestration_v2_projection_runs GROUP BY thread_id) m ON r.thread_id=m.thread_id AND r.ordinal=m.mo"):
        model = None
        try:
            model = json.loads(r["payload_json"] or "{}").get("modelSelection", {}).get("model")
        except Exception:
            pass
        latest_run[r["thread_id"]] = (r["run_id"], r["status"], r["provider"], model, r["requested_at"])
threads = []
if "orchestration_v2_projection_threads" in tables:
    has_p = "projection_projects" in tables
    active_ord = "CASE WHEN EXISTS (SELECT 1 FROM orchestration_v2_projection_runs r WHERE r.thread_id=t.thread_id AND r.status IN (\"running\",\"starting\",\"preparing\",\"queued\",\"waiting\") AND r.ordinal=(SELECT MAX(r2.ordinal) FROM orchestration_v2_projection_runs r2 WHERE r2.thread_id=t.thread_id)) THEN 0 ELSE 1 END, " if "orchestration_v2_projection_runs" in tables else ""
    q = f"SELECT t.thread_id, t.project_id, COALESCE(p.title,\"Workspace\") pt, p.workspace_root wr, t.title, t.default_provider, t.updated_at, t.payload_json FROM orchestration_v2_projection_threads t LEFT JOIN projection_projects p ON p.project_id=t.project_id WHERE t.deleted_at IS NULL AND t.archived_at IS NULL AND t.thread_id NOT LIKE \"thread:subagent:%\" ORDER BY {active_ord}t.updated_at DESC LIMIT 25" if has_p else f"SELECT t.thread_id, t.project_id, \"Workspace\" pt, NULL wr, t.title, t.default_provider, t.updated_at, t.payload_json FROM orchestration_v2_projection_threads t WHERE t.deleted_at IS NULL AND t.archived_at IS NULL AND t.thread_id NOT LIKE \"thread:subagent:%\" ORDER BY {active_ord}t.updated_at DESC LIMIT 25"
    for r in con.execute(q):
        tid = r["thread_id"]
        pj = {}
        try:
            pj = json.loads(r["payload_json"] or "{}")
        except Exception:
            pass
        rel = str((pj.get("lineage") or {}).get("relationshipToParent") or "").lower()
        is_sub = tid.startswith("thread:subagent:") or rel in ("subagent", "delegate")
        run = latest_run.get(tid)
        pc, pk = pending.get(tid, (0, None))
        raw_st = (run[1] if run else "idle").lower()
        if pc > 0:
            st = "waiting"
        elif raw_st in ("running","preparing","starting","queued"):
            st = "running" if server_online else "idle"
        elif raw_st in ("waiting","completed","failed"):
            st = raw_st
        elif raw_st in ("interrupted","cancelled"):
            st = "interrupted"
        else:
            st = "idle"
        threads.append({
            "threadId": tid,
            "projectId": r["project_id"],
            "projectTitle": r["pt"],
            "workspaceRoot": r["wr"],
            "title": r["title"],
            "status": st,
            "provider": (run[2] if run else None) or r["default_provider"],
            "model": (run[3] if run else None) or (pj.get("modelSelection") or {}).get("model"),
            "branch": pj.get("branch"),
            "activeRunId": run[0] if run else None,
            "startedAt": run[4] if run else None,
            "updatedAt": r["updated_at"],
            "pendingRequestCount": pc,
            "pendingRequestKind": pk,
            "activeSubagents": sub_by_t.get(tid, 0),
            "isSubagentThread": is_sub,
        })
working = sum(1 for t in threads if not t["isSubagentThread"] and t["status"] == "running")
attn = sum(t["pendingRequestCount"] for t in threads)
print(json.dumps({"serverOnline": server_online, "workingCount": working, "attentionCount": attn, "subagentActiveCount": sub_total, "workflowActiveCount": wf_total, "threads": threads}))
"#;

/// Scans ~/.ssh/config for non-wildcard host aliases and matches each unique host's
/// remote `~/.t3/userdata/environment-id` against T3 Code's linked peer environment IDs.
/// Probes candidate aliases concurrently so unreachable hosts never stall discovery serially.
pub async fn discover_peer_ssh_bindings(
    peer_ids: &[String],
    enabled: &impl Fn() -> bool,
) -> HashMap<String, String> {
    discover_peer_ssh_bindings_with_config(peer_ids, enabled, || {
        let path = dirs::home_dir()?.join(".ssh").join("config");
        fs::read_to_string(path).ok()
    })
    .await
}

async fn discover_peer_ssh_bindings_with_config(
    peer_ids: &[String],
    enabled: &impl Fn() -> bool,
    read_config: impl FnOnce() -> Option<String>,
) -> HashMap<String, String> {
    let mut bindings: HashMap<String, (usize, String)> = HashMap::new();
    if !enabled() || peer_ids.is_empty() {
        return HashMap::new();
    }
    let wanted: HashSet<String> = peer_ids.iter().cloned().collect();

    let Some(raw) = read_config() else {
        return HashMap::new();
    };

    let aliases: Vec<String> = parse_ssh_config_aliases(&raw).into_iter().take(8).collect();
    if aliases.is_empty() || !enabled() {
        return HashMap::new();
    }

    let mut join_set = tokio::task::JoinSet::new();
    for (priority_idx, alias) in aliases.into_iter().enumerate() {
        join_set.spawn(async move {
            let env_id = probe_ssh_environment_id(&alias).await;
            (priority_idx, alias, env_id)
        });
    }

    while let Some(joined) = join_set.join_next().await {
        if !enabled() {
            join_set.abort_all();
            return HashMap::new();
        }
        let Ok((priority_idx, alias, Some(env_id))) = joined else {
            continue;
        };
        if !wanted.contains(&env_id) {
            continue;
        }
        bindings
            .entry(env_id)
            .and_modify(|existing| {
                if priority_idx < existing.0 {
                    *existing = (priority_idx, alias.clone());
                }
            })
            .or_insert((priority_idx, alias));

        if bindings.len() >= wanted.len() {
            join_set.abort_all();
            break;
        }
    }

    bindings
        .into_iter()
        .map(|(env_id, (_, alias))| (env_id, alias))
        .collect()
}

/// Polls a linked T3 Code peer environment using its auto-discovered SSH host alias.
pub async fn poll_linked_peer_via_ssh(
    peer_id: &str,
    peer_label: &str,
    ssh_alias: &str,
) -> CachedRemoteResult {
    let cfg = RemoteVmConfig {
        id: peer_id.to_string(),
        label: peer_label.to_string(),
        ssh_target: ssh_alias.to_string(),
        ssh_port: 22,
        ssh_key_path: None,
        remote_t3_data_dir: "~/.t3/userdata".to_string(),
        enabled: true,
        poll_interval_sec: 5,
    };
    let mut res = poll_vm(&cfg, HostKeyChecking::Strict).await;
    res.env_summary.kind = "linked_peer".to_string();
    res
}

async fn probe_ssh_environment_id(alias: &str) -> Option<String> {
    if alias.trim().is_empty() || alias.starts_with('-') {
        return None;
    }
    let mut cmd = Command::new("ssh");
    cmd.args([
        "-o",
        "BatchMode=yes",
        "-o",
        "ConnectTimeout=3",
        "-o",
        HostKeyChecking::Strict.ssh_option(),
        alias,
        "cat ~/.t3/userdata/environment-id 2>/dev/null",
    ]);
    #[cfg(windows)]
    cmd.creation_flags(CREATE_NO_WINDOW);

    let output = tokio::time::timeout(Duration::from_secs(5), cmd.output())
        .await
        .ok()?
        .ok()?;
    if !output.status.success() {
        return None;
    }
    let id = String::from_utf8_lossy(&output.stdout).trim().to_string();
    if id.is_empty() {
        None
    } else {
        Some(id)
    }
}

/// Parses `~/.ssh/config` into unique, deduplicated non-wildcard host aliases (preferring shorter
/// base aliases when multiple entries share the same `HostName`, e.g. `t3-oci` over `t3-oci-gui`).
fn parse_ssh_config_aliases(raw: &str) -> Vec<String> {
    let mut entries: Vec<(String, Option<String>)> = Vec::new();
    let mut current_aliases: Vec<String> = Vec::new();
    let mut current_hostname: Option<String> = None;

    let flush = |aliases: &mut Vec<String>,
                 hostname: &mut Option<String>,
                 out: &mut Vec<(String, Option<String>)>| {
        for a in aliases.drain(..) {
            out.push((a, hostname.clone()));
        }
        *hostname = None;
    };

    for line in raw.lines() {
        let trimmed = line.split('#').next().unwrap_or("").trim();
        if trimmed.is_empty() {
            continue;
        }
        let mut parts = trimmed.split_whitespace();
        let Some(key) = parts.next() else { continue };
        if key.eq_ignore_ascii_case("host") {
            flush(&mut current_aliases, &mut current_hostname, &mut entries);
            for tok in parts {
                if !tok.contains('*') && !tok.contains('?') && !tok.starts_with('!') {
                    current_aliases.push(tok.to_string());
                }
            }
        } else if key.eq_ignore_ascii_case("hostname") {
            if let Some(hn) = parts.next() {
                current_hostname = Some(hn.to_ascii_lowercase());
            }
        }
    }
    flush(&mut current_aliases, &mut current_hostname, &mut entries);

    // Prioritize shorter / t3-like aliases and deduplicate by HostName
    entries.sort_by_key(|(alias, _)| {
        let lower = alias.to_ascii_lowercase();
        let priority = if lower.contains("t3") || lower.contains("oci") || lower.contains("cloud") {
            0
        } else {
            1
        };
        (priority, alias.len(), lower)
    });

    let mut seen_hostnames: HashSet<String> = HashSet::new();
    let mut seen_aliases: HashSet<String> = HashSet::new();
    let mut result = Vec::new();

    for (alias, hn_opt) in entries {
        if !seen_aliases.insert(alias.to_ascii_lowercase()) {
            continue;
        }
        if let Some(hn) = hn_opt {
            if !seen_hostnames.insert(hn) {
                continue;
            }
        }
        result.push(alias);
    }

    result
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn disabled_peer_ssh_discovery_skips_config_read() {
        let peer_ids = ["linked-peer".to_string()];
        let bindings = discover_peer_ssh_bindings_with_config(&peer_ids, &|| false, || {
            panic!("SSH config must not be read")
        })
        .await;
        assert!(bindings.is_empty());
    }

    #[tokio::test]
    async fn enabled_peer_ssh_discovery_reads_config_when_there_are_linked_peers() {
        let peer_ids = ["linked-peer".to_string()];
        let read_config = std::cell::Cell::new(false);
        let bindings = discover_peer_ssh_bindings_with_config(&peer_ids, &|| true, || {
            read_config.set(true);
            None
        })
        .await;
        assert!(read_config.get());
        assert!(bindings.is_empty());
    }

    #[test]
    fn deduplicates_ssh_config_aliases_by_hostname_and_prioritizes_base_t3_alias() {
        let cfg = r#"
# Example config
Host *
    ServerAliveInterval 60

Host t3-oci-gui
    HostName 168.110.221.124
    User ubuntu

Host t3-oci
    HostName 168.110.221.124
    User ubuntu

Host devbox
    HostName 10.0.0.5
"#;
        let aliases = parse_ssh_config_aliases(cfg);
        assert_eq!(aliases, vec!["t3-oci".to_string(), "devbox".to_string()]);
    }
}

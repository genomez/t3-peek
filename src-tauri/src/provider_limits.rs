use crate::types::{ProviderLimitSummary, ProviderLimitWindow};
use chrono::{DateTime, Duration, TimeZone, Utc};
use rusqlite::{Connection, OpenFlags};
use serde::Deserialize;
use std::collections::{BTreeMap, HashMap};
use std::fs;
use std::path::{Path, PathBuf};

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct T3SettingsFile {
    #[serde(default)]
    provider_instances: HashMap<String, T3ProviderInstance>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct T3ProviderInstance {
    driver: Option<String>,
    display_name: Option<String>,
    accent_color: Option<String>,
    #[serde(default = "default_enabled")]
    enabled: bool,
}

fn default_enabled() -> bool {
    true
}

#[derive(Debug, Clone)]
struct ProviderMeta {
    id: String,
    driver: String,
    label: String,
    short_label: String,
    accent_color: String,
}

pub fn read_provider_limits(data_dir: &Path) -> Vec<ProviderLimitSummary> {
    let now = Utc::now();
    let mut providers: BTreeMap<String, ProviderMeta> = BTreeMap::new();

    // 1. Discover configured provider instances from T3 Code's settings.json
    let settings_path = data_dir.join("settings.json");
    if let Ok(raw) = fs::read_to_string(&settings_path) {
        if let Ok(parsed) = serde_json::from_str::<T3SettingsFile>(&raw) {
            for (id, inst) in parsed.provider_instances {
                if !inst.enabled {
                    continue;
                }
                let driver = inst.driver.unwrap_or_else(|| infer_driver(&id));
                let label = inst
                    .display_name
                    .filter(|s| !s.trim().is_empty())
                    .unwrap_or_else(|| pretty_provider_label(&id, &driver));
                let accent = inst
                    .accent_color
                    .filter(|s| !s.trim().is_empty())
                    .unwrap_or_else(|| default_accent_for_driver(&driver));
                let short_label = make_short_label(&id, &label, &driver);
                providers.insert(
                    id.clone(),
                    ProviderMeta {
                        id,
                        driver,
                        label,
                        short_label,
                        accent_color: accent,
                    },
                );
            }
        }
    }

    // 2. Query statev2.sqlite for 5h / 7d run counts and any active quota-reached resets
    let mut runs_5h: HashMap<String, u32> = HashMap::new();
    let mut runs_7d: HashMap<String, u32> = HashMap::new();
    let mut active_quota_resets: HashMap<String, DateTime<Utc>> = HashMap::new();

    let db_path = data_dir.join("statev2.sqlite");
    if db_path.exists() {
        if let Ok(conn) = Connection::open_with_flags(
            &db_path,
            OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_NO_MUTEX,
        ) {
            let _ = conn.busy_timeout(std::time::Duration::from_millis(250));
            collect_sqlite_provider_usage(
                &conn,
                now,
                &mut providers,
                &mut runs_5h,
                &mut runs_7d,
                &mut active_quota_resets,
            );
        }
    }

    // 3. Read official Codex rate limits from ~/.codex/sessions if present
    let codex_windows = read_latest_codex_rate_limits(now);
    if !codex_windows.is_empty() && !providers.values().any(|p| p.driver == "codex") {
        providers.insert(
            "codex".to_string(),
            ProviderMeta {
                id: "codex".to_string(),
                driver: "codex".to_string(),
                label: "Codex".to_string(),
                short_label: "CX".to_string(),
                accent_color: default_accent_for_driver("codex"),
            },
        );
    }

    // 4. Read Claude rolling 5h & 7d usage from T3's usage-scan-cache if present
    let claude_usage = read_claude_usage_cache(data_dir, now);
    let has_claude_creds = dirs::home_dir()
        .map(|h| h.join(".claude").join(".credentials.json").exists())
        .unwrap_or(false);
    if (claude_usage.is_some() || has_claude_creds)
        && !providers
            .values()
            .any(|p| p.driver == "claudeAgent" || p.driver == "claude")
    {
        providers.insert(
            "claudeAgent".to_string(),
            ProviderMeta {
                id: "claudeAgent".to_string(),
                driver: "claudeAgent".to_string(),
                label: "Claude".to_string(),
                short_label: "CL".to_string(),
                accent_color: default_accent_for_driver("claudeAgent"),
            },
        );
    }

    // 5. Build clean ProviderLimitSummary entries
    let mut results = Vec::new();
    for meta in providers.into_values() {
        let reset_at = active_quota_resets.get(&meta.id).copied();
        let quota_reached = reset_at.map(|r| r > now).unwrap_or(false);

        let windows = if meta.driver == "codex" && !codex_windows.is_empty() {
            codex_windows.clone()
        } else if meta.driver == "claudeAgent" || meta.driver == "claude" {
            build_claude_windows(
                runs_5h.get(&meta.id).copied().unwrap_or(0),
                runs_7d.get(&meta.id).copied().unwrap_or(0),
                claude_usage.as_ref(),
                reset_at,
                now,
            )
        } else {
            build_instance_windows(
                &meta.label,
                runs_5h.get(&meta.id).copied().unwrap_or(0),
                runs_7d.get(&meta.id).copied().unwrap_or(0),
                reset_at,
                now,
            )
        };

        let effective_quota_reached =
            quota_reached || windows.iter().any(|w| w.used_percent >= 99.5);

        results.push(ProviderLimitSummary {
            id: meta.id,
            driver: meta.driver,
            label: meta.label,
            short_label: meta.short_label,
            accent_color: meta.accent_color,
            quota_reached: effective_quota_reached,
            windows,
        });
    }

    // Stable ordering: active/recent usage first, then alphabetical by label
    results.sort_by(|a, b| {
        let a_max = a
            .windows
            .iter()
            .map(|w| w.used_percent as i64)
            .max()
            .unwrap_or(0);
        let b_max = b
            .windows
            .iter()
            .map(|w| w.used_percent as i64)
            .max()
            .unwrap_or(0);
        b_max.cmp(&a_max).then_with(|| a.label.cmp(&b.label))
    });

    // Disambiguate duplicate short labels cleanly (e.g., two Antigravity instances -> AG1, AG2)
    let mut counts: HashMap<String, usize> = HashMap::new();
    for item in &results {
        *counts.entry(item.short_label.clone()).or_insert(0) += 1;
    }
    let mut seen: HashMap<String, usize> = HashMap::new();
    for item in &mut results {
        if counts.get(&item.short_label).copied().unwrap_or(0) > 1 {
            let n = seen.entry(item.short_label.clone()).or_insert(0);
            *n += 1;
            item.short_label = format!("{}{}", item.short_label, n);
        }
    }

    results
}

fn collect_sqlite_provider_usage(
    conn: &Connection,
    now: DateTime<Utc>,
    providers: &mut BTreeMap<String, ProviderMeta>,
    runs_5h: &mut HashMap<String, u32>,
    runs_7d: &mut HashMap<String, u32>,
    active_quota_resets: &mut HashMap<String, DateTime<Utc>>,
) {
    let cutoff_5h = (now - Duration::hours(5)).to_rfc3339();
    let cutoff_7d = (now - Duration::days(7)).to_rfc3339();

    if table_exists(conn, "orchestration_v2_projection_runs") {
        if let Ok(mut stmt) = conn.prepare(
            "SELECT COALESCE(NULLIF(provider_instance_id, ''), provider) AS pid,
                    provider,
                    SUM(CASE WHEN requested_at >= ?1 THEN 1 ELSE 0 END) AS cnt_5h,
                    COUNT(*) AS cnt_7d
             FROM orchestration_v2_projection_runs
             WHERE requested_at >= ?2 AND COALESCE(provider_instance_id, provider) IS NOT NULL
             GROUP BY pid, provider",
        ) {
            if let Ok(rows) = stmt.query_map([&cutoff_5h, &cutoff_7d], |row| {
                Ok((
                    row.get::<_, String>(0)?,
                    row.get::<_, Option<String>>(1)?,
                    row.get::<_, i64>(2)?,
                    row.get::<_, i64>(3)?,
                ))
            }) {
                for (pid, prov, c5, c7) in rows.flatten() {
                    *runs_5h.entry(pid.clone()).or_insert(0) += c5.max(0) as u32;
                    *runs_7d.entry(pid.clone()).or_insert(0) += c7.max(0) as u32;
                    if !providers.contains_key(&pid) {
                        let driver = prov
                            .as_deref()
                            .map(infer_driver)
                            .unwrap_or_else(|| infer_driver(&pid));
                        let label = pretty_provider_label(&pid, &driver);
                        let short_label = make_short_label(&pid, &label, &driver);
                        providers.insert(
                            pid.clone(),
                            ProviderMeta {
                                id: pid,
                                driver: driver.clone(),
                                label,
                                short_label,
                                accent_color: default_accent_for_driver(&driver),
                            },
                        );
                    }
                }
            }
        }
    }

    // Detect active quota-reached / rate-limit errors with reset countdowns
    if table_exists(conn, "orchestration_v2_projection_turn_items")
        && table_exists(conn, "orchestration_v2_projection_runs")
    {
        if let Ok(mut stmt) = conn.prepare(
            "SELECT COALESCE(NULLIF(r.provider_instance_id, ''), r.provider) AS pid,
                    ti.updated_at,
                    ti.payload_json
             FROM orchestration_v2_projection_turn_items ti
             INNER JOIN orchestration_v2_projection_runs r ON r.run_id = ti.run_id
             WHERE ti.updated_at >= ?1
               AND (ti.type = 'error' OR ti.status = 'failed' OR ti.turn_item_id LIKE '%terminal-failure%')
               AND (lower(ti.payload_json) LIKE '%quota reached%' OR lower(ti.payload_json) LIKE '%rate limit%')
             ORDER BY ti.updated_at DESC
             LIMIT 40",
        ) {
            if let Ok(rows) = stmt.query_map([&cutoff_7d], |row| {
                Ok((
                    row.get::<_, Option<String>>(0)?,
                    row.get::<_, String>(1)?,
                    row.get::<_, Option<String>>(2)?,
                ))
            }) {
                for (pid_opt, updated_str, payload_opt) in rows.flatten() {
                    let Some(pid) = pid_opt else { continue };
                    let Some(payload) = payload_opt else { continue };
                    if active_quota_resets.contains_key(&pid) {
                        continue;
                    }
                    let Ok(ts) = DateTime::parse_from_rfc3339(&updated_str) else {
                        continue;
                    };
                    if let Some(dur) = parse_resets_in_duration(&payload) {
                        let reset_dt = ts.with_timezone(&Utc) + dur;
                        if reset_dt > now {
                            active_quota_resets.insert(pid, reset_dt);
                        }
                    }
                }
            }
        }
    }
}

#[derive(Debug, Default)]
struct ClaudeWindowTotals {
    tokens_5h: u64,
    msgs_5h: u32,
    tokens_7d: u64,
    msgs_7d: u32,
}

fn read_claude_usage_cache(data_dir: &Path, now: DateTime<Utc>) -> Option<ClaudeWindowTotals> {
    // Look for usage-scan-cache-*.json (e.g. usage-scan-cache-v17.json)
    let cache_path = fs::read_dir(data_dir)
        .ok()?
        .flatten()
        .map(|e| e.path())
        .filter(|p| {
            p.file_name()
                .and_then(|n| n.to_str())
                .map(|n| n.starts_with("usage-scan-cache-") && n.ends_with(".json"))
                .unwrap_or(false)
        })
        .max_by_key(|p| {
            fs::metadata(p)
                .and_then(|m| m.modified())
                .ok()
        })?;

    let raw = fs::read_to_string(&cache_path).ok()?;
    let val: serde_json::Value = serde_json::from_str(&raw).ok()?;
    let files = val.get("files")?.as_object()?;

    let now_ms = now.timestamp_millis();
    let cutoff_5h_ms = now_ms - 5 * 3600 * 1000;
    let cutoff_7d_ms = now_ms - 7 * 24 * 3600 * 1000;

    let mut totals = ClaudeWindowTotals::default();
    let mut saw_claude = false;

    for entry in files.values() {
        if entry.get("p").and_then(|v| v.as_str()) != Some("claude") {
            continue;
        }
        saw_claude = true;
        let mtime_ms = entry.get("m").and_then(|v| v.as_f64()).unwrap_or(0.0) as i64;
        if mtime_ms < cutoff_7d_ms {
            continue;
        }
        if let Some(records) = entry.get("r").and_then(|v| v.as_array()) {
            for rec in records {
                let Some(arr) = rec.as_array() else { continue };
                let ts_ms = arr.first().and_then(|v| v.as_i64()).unwrap_or(0);
                if ts_ms < cutoff_7d_ms {
                    continue;
                }
                // Record format: [ts_ms, model_idx, sess_idx, in_tok, cache_create, cache_read, out_tok, ...]
                let in_tok = arr.get(3).and_then(|v| v.as_u64()).unwrap_or(0);
                let out_tok = arr.get(6).and_then(|v| v.as_u64()).unwrap_or(0);
                let tok = in_tok.saturating_add(out_tok);
                totals.tokens_7d = totals.tokens_7d.saturating_add(tok);
                totals.msgs_7d = totals.msgs_7d.saturating_add(1);
                if ts_ms >= cutoff_5h_ms {
                    totals.tokens_5h = totals.tokens_5h.saturating_add(tok);
                    totals.msgs_5h = totals.msgs_5h.saturating_add(1);
                }
            }
        }
    }

    if saw_claude {
        Some(totals)
    } else {
        None
    }
}

fn build_claude_windows(
    runs_5h: u32,
    runs_7d: u32,
    cache: Option<&ClaudeWindowTotals>,
    reset_at: Option<DateTime<Utc>>,
    now: DateTime<Utc>,
) -> Vec<ProviderLimitWindow> {
    let msgs_5h = cache.map(|c| c.msgs_5h).unwrap_or(0).max(runs_5h);
    let msgs_7d = cache.map(|c| c.msgs_7d).unwrap_or(0).max(runs_7d);
    let tok_5h = cache.map(|c| c.tokens_5h).unwrap_or(0);
    let tok_7d = cache.map(|c| c.tokens_7d).unwrap_or(0);

    let quota_hit = reset_at.map(|r| r > now).unwrap_or(false);
    let pct_5h = if quota_hit {
        100.0
    } else {
        ((msgs_5h as f64 / 45.0) * 100.0).min(99.0)
    };
    let pct_7d = if quota_hit {
        100.0
    } else {
        ((msgs_7d as f64 / 450.0) * 100.0).min(99.0)
    };

    let detail_5h = if quota_hit {
        format!("Limit reached · resets in {}", format_countdown(reset_at.unwrap() - now))
    } else if tok_5h > 0 {
        format!("{} · {} msgs in 5h", format_tokens(tok_5h), msgs_5h)
    } else {
        format!("{} run{} in last 5h", msgs_5h, if msgs_5h == 1 { "" } else { "s" })
    };

    let detail_7d = if tok_7d > 0 {
        format!("{} · {} msgs in 7d", format_tokens(tok_7d), msgs_7d)
    } else {
        format!("{} run{} in last 7d", msgs_7d, if msgs_7d == 1 { "" } else { "s" })
    };

    vec![
        ProviderLimitWindow {
            id: "5h".to_string(),
            label: "5h".to_string(),
            used_percent: pct_5h.round(),
            resets_at: reset_at.filter(|r| *r > now).map(|r| r.to_rfc3339()),
            is_exact: quota_hit,
            detail: detail_5h,
        },
        ProviderLimitWindow {
            id: "7d".to_string(),
            label: "7d".to_string(),
            used_percent: pct_7d.round(),
            resets_at: None,
            is_exact: false,
            detail: detail_7d,
        },
    ]
}

fn build_instance_windows(
    _label: &str,
    runs_5h: u32,
    runs_7d: u32,
    reset_at: Option<DateTime<Utc>>,
    now: DateTime<Utc>,
) -> Vec<ProviderLimitWindow> {
    let quota_hit = reset_at.map(|r| r > now).unwrap_or(false);
    let pct_5h = if quota_hit {
        100.0
    } else {
        ((runs_5h as f64 / 40.0) * 100.0).min(99.0)
    };
    let pct_7d = if quota_hit {
        100.0
    } else {
        ((runs_7d as f64 / 200.0) * 100.0).min(99.0)
    };

    let reset_rfc = reset_at.filter(|r| *r > now).map(|r| r.to_rfc3339());
    let detail_5h = if quota_hit {
        format!(
            "Quota reached · resets in {}",
            format_countdown(reset_at.unwrap() - now)
        )
    } else {
        format!(
            "{} run{} in last 5h",
            runs_5h,
            if runs_5h == 1 { "" } else { "s" }
        )
    };
    let detail_7d = if quota_hit {
        format!(
            "Quota reached · {} runs in 7d · resets in {}",
            runs_7d,
            format_countdown(reset_at.unwrap() - now)
        )
    } else {
        format!(
            "{} run{} in last 7d",
            runs_7d,
            if runs_7d == 1 { "" } else { "s" }
        )
    };

    vec![
        ProviderLimitWindow {
            id: "5h".to_string(),
            label: "5h".to_string(),
            used_percent: pct_5h.round(),
            resets_at: reset_rfc.clone(),
            is_exact: quota_hit,
            detail: detail_5h,
        },
        ProviderLimitWindow {
            id: "7d".to_string(),
            label: "7d".to_string(),
            used_percent: pct_7d.round(),
            resets_at: reset_rfc,
            is_exact: quota_hit,
            detail: detail_7d,
        },
    ]
}

fn read_latest_codex_rate_limits(now: DateTime<Utc>) -> Vec<ProviderLimitWindow> {
    let Some(home) = dirs::home_dir() else {
        return Vec::new();
    };
    let sessions_root = home.join(".codex").join("sessions");
    if !sessions_root.is_dir() {
        return Vec::new();
    }

    let mut jsonl_files: Vec<(std::time::SystemTime, PathBuf)> = Vec::new();
    collect_recent_jsonl(&sessions_root, 0, &mut jsonl_files);
    jsonl_files.sort_by(|a, b| b.0.cmp(&a.0));

    for (_, path) in jsonl_files.into_iter().take(6) {
        let Ok(raw) = fs::read_to_string(&path) else {
            continue;
        };
        for line in raw.lines().rev() {
            if !line.contains("rate_limits") {
                continue;
            }
            if let Some(windows) = parse_codex_rate_limit_line(line, now) {
                return windows;
            }
        }
    }

    Vec::new()
}

fn collect_recent_jsonl(
    dir: &Path,
    depth: usize,
    out: &mut Vec<(std::time::SystemTime, PathBuf)>,
) {
    if depth > 4 {
        return;
    }
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let p = entry.path();
        if p.is_dir() {
            collect_recent_jsonl(&p, depth + 1, out);
        } else if p.extension().and_then(|e| e.to_str()) == Some("jsonl") {
            if let Ok(meta) = entry.metadata() {
                if let Ok(mtime) = meta.modified() {
                    out.push((mtime, p));
                }
            }
        }
    }
}

fn parse_codex_rate_limit_line(line: &str, now: DateTime<Utc>) -> Option<Vec<ProviderLimitWindow>> {
    let v: serde_json::Value = serde_json::from_str(line).ok()?;
    let rl = v
        .get("payload")
        .and_then(|p| p.get("rate_limits"))
        .or_else(|| v.get("rate_limits"))?;

    let mut windows = Vec::new();
    for key in ["primary", "secondary"] {
        let Some(win) = rl.get(key) else { continue };
        let used_raw = win.get("used_percent").and_then(|x| x.as_f64())?;
        let window_mins = win
            .get("window_minutes")
            .and_then(|x| x.as_u64())
            .unwrap_or(if key == "primary" { 300 } else { 10080 });
        let resets_epoch = win.get("resets_at").and_then(|x| x.as_i64());
        let reset_dt = resets_epoch.and_then(|sec| Utc.timestamp_opt(sec, 0).single());

        let expired = reset_dt.map(|dt| dt <= now).unwrap_or(false);
        let used_pct = if expired {
            0.0
        } else {
            used_raw.clamp(0.0, 100.0)
        };
        let label = format_window_minutes(window_mins);
        let detail = if let Some(dt) = reset_dt.filter(|dt| *dt > now) {
            format!(
                "{}% used · resets in {}",
                used_pct.round() as u32,
                format_countdown(dt - now)
            )
        } else {
            format!("{}% used ({} window)", used_pct.round() as u32, label)
        };

        windows.push(ProviderLimitWindow {
            id: label.clone(),
            label,
            used_percent: used_pct.round(),
            resets_at: reset_dt.filter(|dt| *dt > now).map(|dt| dt.to_rfc3339()),
            is_exact: true,
            detail,
        });
    }

    if windows.is_empty() {
        None
    } else {
        Some(windows)
    }
}

fn parse_resets_in_duration(text: &str) -> Option<Duration> {
    let lower = text.to_ascii_lowercase();
    let idx = lower.find("resets in ")?;
    let slice = &lower[idx + "resets in ".len()..];
    let token = slice
        .split(|c: char| c.is_whitespace() || c == '.' || c == '"' || c == '\\' || c == ',')
        .find(|s| !s.is_empty())?;

    let mut total_secs: i64 = 0;
    let mut num_buf = String::new();
    for ch in token.chars() {
        if ch.is_ascii_digit() {
            num_buf.push(ch);
        } else if !num_buf.is_empty() {
            let n: i64 = num_buf.parse().ok()?;
            num_buf.clear();
            match ch {
                'd' => total_secs += n * 86_400,
                'h' => total_secs += n * 3_600,
                'm' => total_secs += n * 60,
                's' => total_secs += n,
                _ => break,
            }
        }
    }

    if total_secs > 0 {
        Some(Duration::seconds(total_secs))
    } else {
        None
    }
}

fn format_window_minutes(mins: u64) -> String {
    if mins >= 1440 && mins % 1440 == 0 {
        format!("{}d", mins / 1440)
    } else if mins >= 60 && mins % 60 == 0 {
        format!("{}h", mins / 60)
    } else {
        format!("{}m", mins)
    }
}

fn format_countdown(dur: Duration) -> String {
    let secs = dur.num_seconds().max(0);
    let days = secs / 86_400;
    let hours = (secs % 86_400) / 3_600;
    let mins = (secs % 3_600) / 60;
    if days > 0 {
        format!("{}d {}h", days, hours)
    } else if hours > 0 {
        format!("{}h {}m", hours, mins)
    } else {
        format!("{}m", mins.max(1))
    }
}

fn format_tokens(tokens: u64) -> String {
    if tokens >= 1_000_000 {
        format!("{:.1}M tok", tokens as f64 / 1_000_000.0)
    } else if tokens >= 1_000 {
        format!("{}k tok", tokens / 1_000)
    } else {
        format!("{} tok", tokens)
    }
}

fn infer_driver(id: &str) -> String {
    let lower = id.to_ascii_lowercase();
    if lower.starts_with("antigravity") {
        "antigravity".to_string()
    } else if lower.starts_with("claude") {
        "claudeAgent".to_string()
    } else if lower.starts_with("codex") {
        "codex".to_string()
    } else if lower.starts_with("grok") {
        "grok".to_string()
    } else if lower.starts_with("cursor") {
        "cursor".to_string()
    } else {
        id.to_string()
    }
}

fn pretty_provider_label(id: &str, driver: &str) -> String {
    match driver {
        "claudeAgent" | "claude" => "Claude".to_string(),
        "codex" => "Codex".to_string(),
        "antigravity" => {
            if id == "antigravity" {
                "Antigravity".to_string()
            } else if let Some(suffix) = id.strip_prefix("antigravity_") {
                format!("Antigravity {}", suffix.trim_start_matches("antigravity_"))
            } else {
                id.to_string()
            }
        }
        _ => id.to_string(),
    }
}

fn make_short_label(id: &str, label: &str, driver: &str) -> String {
    // If label or id has a clear numeric suffix like "Antigravity-375" or "antigravity_2"
    if let Some(last) = label.split(['-', '_', ' ']).next_back() {
        if !last.is_empty() && last.len() <= 3 && last.chars().all(|c| c.is_ascii_digit()) {
            if driver == "antigravity" {
                return if last.len() == 1 {
                    format!("AG{last}")
                } else {
                    last.to_string()
                };
            }
            return last.to_string();
        }
    }
    if let Some(last) = id.split(['-', '_']).next_back() {
        if !last.is_empty() && last.len() <= 3 && last.chars().all(|c| c.is_ascii_digit()) {
            return if driver == "antigravity" && last.len() == 1 {
                format!("AG{last}")
            } else {
                last.to_string()
            };
        }
    }
    match driver {
        "antigravity" => "AG".to_string(),
        "claudeAgent" | "claude" => "CL".to_string(),
        "codex" => "CX".to_string(),
        "grok" => "GK".to_string(),
        "cursor" => "CR".to_string(),
        _ => label
            .chars()
            .filter(|c| c.is_ascii_alphanumeric())
            .take(2)
            .collect::<String>()
            .to_ascii_uppercase(),
    }
}

fn default_accent_for_driver(driver: &str) -> String {
    match driver {
        "antigravity" => "#38bdf8".to_string(),
        "claudeAgent" | "claude" => "#f97316".to_string(),
        "codex" => "#22c55e".to_string(),
        "grok" => "#e4e4e7".to_string(),
        _ => "#a1a1aa".to_string(),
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_antigravity_resets_in_duration() {
        let dur = parse_resets_in_duration(
            "Individual quota reached. Please upgrade your subscription. Resets in 104h24m8s.",
        )
        .unwrap();
        assert_eq!(dur.num_seconds(), 104 * 3600 + 24 * 60 + 8);
    }

    #[test]
    fn parses_codex_primary_and_secondary_rate_limits() {
        let now = Utc.with_ymd_and_hms(2026, 12, 4, 10, 0, 0).unwrap();
        let future_5h = (now + Duration::hours(3)).timestamp();
        let future_7d = (now + Duration::days(4)).timestamp();
        let line = format!(
            r#"{{"payload":{{"rate_limits":{{"primary":{{"used_percent":24.0,"window_minutes":300,"resets_at":{future_5h}}},"secondary":{{"used_percent":62.0,"window_minutes":10080,"resets_at":{future_7d}}}}}}}}}"#
        );
        let wins = parse_codex_rate_limit_line(&line, now).unwrap();
        assert_eq!(wins.len(), 2);
        assert_eq!(wins[0].label, "5h");
        assert_eq!(wins[0].used_percent, 24.0);
        assert!(wins[0].is_exact);
        assert_eq!(wins[1].label, "7d");
        assert_eq!(wins[1].used_percent, 62.0);
    }

    #[test]
    fn generates_distinct_short_labels() {
        assert_eq!(make_short_label("antigravity", "Antigravity", "antigravity"), "AG");
        assert_eq!(make_short_label("antigravity_2", "Antigravity", "antigravity"), "AG2");
        assert_eq!(
            make_short_label("antigravity_antigravity_375", "Antigravity-375", "antigravity"),
            "375"
        );
        assert_eq!(make_short_label("claudeAgent", "Claude", "claudeAgent"), "CL");
        assert_eq!(make_short_label("codex", "Codex", "codex"), "CX");
    }
}

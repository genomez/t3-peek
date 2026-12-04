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

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct CachedProviderFile {
    instance_id: Option<String>,
    driver: Option<String>,
    display_name: Option<String>,
    accent_color: Option<String>,
    #[serde(default)]
    enabled: bool,
    #[serde(default)]
    installed: bool,
    status: Option<String>,
    usage_limits: Option<CachedUsageLimits>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct CachedUsageLimits {
    checked_at: Option<String>,
    #[serde(default)]
    windows: Vec<CachedUsageWindow>,
    unavailable: Option<CachedUsageUnavailable>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct CachedUsageWindow {
    id: Option<String>,
    label: Option<String>,
    kind: Option<String>,
    used_percent: Option<f64>,
    resets_at: Option<String>,
    window_duration_mins: Option<u64>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct CachedUsageUnavailable {
    reason: Option<String>,
    message: Option<String>,
}

#[derive(Debug, Clone)]
struct CachedProviderLimits {
    checked_at: Option<DateTime<Utc>>,
    windows: Vec<ProviderLimitWindow>,
    unavailable_reason: Option<String>,
    unavailable_message: Option<String>,
    enabled: bool,
    installed: bool,
}

#[derive(Debug, Clone)]
struct ProviderMeta {
    id: String,
    driver: String,
    label: String,
    short_label: String,
    accent_color: String,
}

#[derive(Debug, Clone, Copy)]
struct ActiveQuotaReset {
    error_at: DateTime<Utc>,
    resets_at: DateTime<Utc>,
}

fn default_enabled() -> bool {
    true
}

pub fn read_provider_limits(data_dir: &Path) -> Vec<ProviderLimitSummary> {
    let now = Utc::now();
    read_provider_limits_at(data_dir, now)
}

fn read_provider_limits_at(data_dir: &Path, now: DateTime<Utc>) -> Vec<ProviderLimitSummary> {
    let mut providers: BTreeMap<String, ProviderMeta> = BTreeMap::new();
    let mut cached_limits: HashMap<String, CachedProviderLimits> = HashMap::new();

    // 1. Primary source of truth: T3 Code's live provider cache files in `<T3_HOME>/caches/*.json`
    //    (contains exact server-probed `usageLimits.windows` for Antigravity, Claude, Codex, etc.)
    if let Some(caches_dir) = resolve_caches_dir(data_dir) {
        load_t3_cached_provider_limits(&caches_dir, now, &mut providers, &mut cached_limits);
    }

    // 2. Merge configured provider instances from T3 Code's `settings.json` (in case a cache file hasn't been written yet)
    let settings_path = data_dir.join("settings.json");
    if let Ok(raw) = fs::read_to_string(&settings_path) {
        if let Ok(parsed) = serde_json::from_str::<T3SettingsFile>(&raw) {
            for (id, inst) in parsed.provider_instances {
                if !inst.enabled {
                    providers.remove(&id);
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

                providers
                    .entry(id.clone())
                    .and_modify(|meta| {
                        meta.label = label.clone();
                        meta.short_label = short_label.clone();
                        meta.accent_color = accent.clone();
                    })
                    .or_insert(ProviderMeta {
                        id,
                        driver,
                        label,
                        short_label,
                        accent_color: accent,
                    });
            }
        }
    }

    // 3. Query statev2.sqlite for run counts (tooltip context), latest successful run, and active quota countdowns
    let mut runs_5h: HashMap<String, u32> = HashMap::new();
    let mut runs_7d: HashMap<String, u32> = HashMap::new();
    let mut last_ok_at: HashMap<String, DateTime<Utc>> = HashMap::new();
    let mut active_quota_resets: HashMap<String, ActiveQuotaReset> = HashMap::new();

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
                &cached_limits,
                &mut runs_5h,
                &mut runs_7d,
                &mut last_ok_at,
                &mut active_quota_resets,
            );
        }
    }

    // 4. Read official Codex rate limits from ~/.codex/sessions if Codex is installed/enabled
    let codex_windows = read_latest_codex_rate_limits(now);
    let codex_disabled_or_missing = cached_limits
        .get("codex")
        .map(|c| !c.enabled || !c.installed)
        .unwrap_or(false);
    if !codex_windows.is_empty()
        && !codex_disabled_or_missing
        && !providers.values().any(|p| p.driver == "codex")
    {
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

    // 5. Build exact ProviderLimitSummary entries (NEVER fabricate fake percentages from run counts)
    let mut results = Vec::new();
    for meta in providers.into_values() {
        let cache = cached_limits.get(&meta.id);
        let reset = active_quota_resets.get(&meta.id).copied();

        // Only treat a SQLite quota-reached error as active if:
        //  1) its countdown hasn't expired,
        //  2) no newer run succeeded/started on this provider since the error, AND
        //  3) it isn't older than a fresh live probe that returned valid windows.
        let newer_ok = last_ok_at.get(&meta.id).copied();
        let sqlite_quota_active = reset
            .filter(|r| r.resets_at > now)
            .filter(|r| newer_ok.map(|ok_ts| r.error_at > ok_ts).unwrap_or(true))
            .filter(|r| {
                let fresh_cache_windows = cache
                    .filter(|c| !c.windows.is_empty())
                    .and_then(|c| c.checked_at);
                match fresh_cache_windows {
                    Some(checked) => r.error_at > checked,
                    None => true,
                }
            });

        // Skip providers whose T3 cache explicitly marks limits as unsupported (e.g. custom local proxy)
        // unless they hit a real rate-limit error.
        if sqlite_quota_active.is_none() {
            if let Some(c) = cache {
                if c.windows.is_empty()
                    && c.unavailable_reason.as_deref() == Some("unsupported")
                {
                    continue;
                }
            }
        }

        let windows = if let Some(active_reset) = sqlite_quota_active {
            build_exhausted_windows(
                active_reset.resets_at,
                runs_5h.get(&meta.id).copied().unwrap_or(0),
                runs_7d.get(&meta.id).copied().unwrap_or(0),
                now,
            )
        } else if let Some(c) = cache.filter(|c| !c.windows.is_empty()) {
            c.windows.clone()
        } else if meta.driver == "codex" && !codex_windows.is_empty() {
            codex_windows.clone()
        } else {
            build_unprobed_windows(
                runs_5h.get(&meta.id).copied().unwrap_or(0),
                runs_7d.get(&meta.id).copied().unwrap_or(0),
                cache.and_then(|c| c.unavailable_message.as_deref()),
            )
        };

        let effective_quota_reached =
            sqlite_quota_active.is_some() || windows.iter().any(|w| w.used_percent >= 99.5);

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

    // Stable ordering: exact/probed and highest-usage providers first, then alphabetical by label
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
        let a_exact = a.windows.iter().any(|w| w.is_exact);
        let b_exact = b.windows.iter().any(|w| w.is_exact);
        b_max
            .cmp(&a_max)
            .then_with(|| b_exact.cmp(&a_exact))
            .then_with(|| a.label.cmp(&b.label))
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

fn resolve_caches_dir(data_dir: &Path) -> Option<PathBuf> {
    // Standard T3 Code layout: `<T3_HOME>/userdata` -> sibling `<T3_HOME>/caches`
    if let Some(parent) = data_dir.parent() {
        let sibling = parent.join("caches");
        if sibling.is_dir() {
            return Some(sibling);
        }
    }
    let child = data_dir.join("caches");
    if child.is_dir() {
        return Some(child);
    }
    dirs::home_dir()
        .map(|h| h.join(".t3").join("caches"))
        .filter(|p| p.is_dir())
}

fn load_t3_cached_provider_limits(
    caches_dir: &Path,
    now: DateTime<Utc>,
    providers: &mut BTreeMap<String, ProviderMeta>,
    cached_limits: &mut HashMap<String, CachedProviderLimits>,
) {
    let Ok(entries) = fs::read_dir(caches_dir) else {
        return;
    };

    for entry in entries.flatten() {
        let path = entry.path();
        if !path.is_file() || path.extension().and_then(|e| e.to_str()) != Some("json") {
            continue;
        }
        let Ok(raw) = fs::read_to_string(&path) else {
            continue;
        };
        let Ok(file) = serde_json::from_str::<CachedProviderFile>(&raw) else {
            continue;
        };
        let Some(driver) = file.driver.filter(|s| !s.trim().is_empty()) else {
            continue;
        };
        let id = file
            .instance_id
            .filter(|s| !s.trim().is_empty())
            .or_else(|| {
                path.file_stem()
                    .and_then(|s| s.to_str())
                    .map(|s| s.to_string())
            })
            .unwrap_or_else(|| driver.clone());

        let (checked_at, windows, unavailable_reason, unavailable_message) =
            if let Some(ul) = file.usage_limits {
                let checked = ul
                    .checked_at
                    .as_deref()
                    .and_then(|s| DateTime::parse_from_rfc3339(s).ok())
                    .map(|dt| dt.with_timezone(&Utc));
                let parsed_windows = parse_cached_usage_windows(&ul.windows, now);
                let (reason, msg) = match ul.unavailable {
                    Some(u) => (u.reason, u.message),
                    None => (None, None),
                };
                (checked, parsed_windows, reason, msg)
            } else {
                (None, Vec::new(), None, None)
            };

        cached_limits.insert(
            id.clone(),
            CachedProviderLimits {
                checked_at,
                windows,
                unavailable_reason,
                unavailable_message,
                enabled: file.enabled,
                installed: file.installed,
            },
        );

        let is_ready = file.enabled
            && file.installed
            && file.status.as_deref() != Some("disabled")
            && file.status.as_deref() != Some("error");
        if !is_ready {
            continue;
        }

        let label = file
            .display_name
            .filter(|s| !s.trim().is_empty())
            .unwrap_or_else(|| pretty_provider_label(&id, &driver));
        let accent = file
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

fn parse_cached_usage_windows(
    raw_windows: &[CachedUsageWindow],
    now: DateTime<Utc>,
) -> Vec<ProviderLimitWindow> {
    if raw_windows.is_empty() {
        return Vec::new();
    }

    // Count how many windows share each base duration (e.g. Antigravity has both `3p-5h` and `gemini-5h`)
    let mut duration_counts: HashMap<String, usize> = HashMap::new();
    let base_durations: Vec<String> = raw_windows
        .iter()
        .map(|w| infer_window_duration_label(w))
        .collect();
    for d in &base_durations {
        *duration_counts.entry(d.clone()).or_insert(0) += 1;
    }

    let mut ranked: Vec<(u8, i64, String, ProviderLimitWindow)> = Vec::new();
    for (idx, w) in raw_windows.iter().enumerate() {
        let Some(used_raw) = w.used_percent else {
            continue;
        };
        let reset_dt = w
            .resets_at
            .as_deref()
            .and_then(|s| DateTime::parse_from_rfc3339(s).ok())
            .map(|dt| dt.with_timezone(&Utc));

        let expired = reset_dt.map(|dt| dt <= now).unwrap_or(false);
        let used_pct = if expired {
            0.0
        } else {
            used_raw.clamp(0.0, 100.0)
        };

        let base_dur = &base_durations[idx];
        let needs_prefix = duration_counts.get(base_dur).copied().unwrap_or(0) > 1;
        let compact_label = if needs_prefix {
            match infer_bucket_prefix(w) {
                Some(prefix) => format!("{prefix} {base_dur}"),
                None => base_dur.clone(),
            }
        } else {
            base_dur.clone()
        };

        let raw_title = w
            .label
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or(&compact_label);
        let pct_int = used_pct.round() as u32;
        let detail = if let Some(dt) = reset_dt.filter(|dt| *dt > now) {
            format!(
                "{raw_title} · {pct_int}% used · resets in {}",
                format_countdown(dt - now)
            )
        } else {
            format!("{raw_title} · {pct_int}% used")
        };

        let kind_rank = match w.kind.as_deref() {
            Some("session") => 0,
            Some("weekly") => 1,
            _ => {
                if base_dur.ends_with('h') || base_dur.ends_with('m') {
                    0
                } else {
                    1
                }
            }
        };

        let win_id = w
            .id
            .clone()
            .filter(|s| !s.trim().is_empty())
            .unwrap_or_else(|| compact_label.clone());

        ranked.push((
            kind_rank,
            -(used_pct * 100.0).round() as i64,
            win_id.clone(),
            ProviderLimitWindow {
                id: win_id,
                label: compact_label,
                used_percent: used_pct.round(),
                resets_at: reset_dt.filter(|dt| *dt > now).map(|dt| dt.to_rfc3339()),
                is_exact: true,
                detail,
            },
        ));
    }

    // Order: 5h/session windows first (highest usage first so active bucket shows by default),
    // then 7d/weekly windows (highest usage first).
    ranked.sort_by(|a, b| a.0.cmp(&b.0).then_with(|| a.1.cmp(&b.1)).then_with(|| a.2.cmp(&b.2)));
    ranked.into_iter().map(|(_, _, _, w)| w).collect()
}

fn infer_window_duration_label(w: &CachedUsageWindow) -> String {
    if let Some(mins) = w.window_duration_mins.filter(|m| *m > 0) {
        return format_window_minutes(mins);
    }
    if let Some(kind) = w.kind.as_deref() {
        match kind {
            "session" => return "5h".to_string(),
            "weekly" => return "7d".to_string(),
            _ => {}
        }
    }
    let id_low = w.id.as_deref().unwrap_or("").to_ascii_lowercase();
    if id_low.contains("weekly") || id_low.contains("7d") {
        "7d".to_string()
    } else {
        "5h".to_string()
    }
}

fn infer_bucket_prefix(w: &CachedUsageWindow) -> Option<String> {
    let id_low = w.id.as_deref().unwrap_or("").to_ascii_lowercase();
    let label_low = w.label.as_deref().unwrap_or("").to_ascii_lowercase();

    if id_low.starts_with("gemini") || label_low.starts_with("gemini") {
        return Some("G".to_string());
    }
    if id_low.starts_with("3p") || label_low.contains("claude & gpt") || label_low.contains("shared")
    {
        return Some("3P".to_string());
    }
    if id_low.contains("opus") || label_low.contains("opus") {
        return Some("OP".to_string());
    }
    if id_low.contains("sonnet") || label_low.contains("sonnet") {
        return Some("SN".to_string());
    }
    if id_low.starts_with("claude") || label_low.starts_with("claude") {
        return Some("CL".to_string());
    }
    if id_low.starts_with("codex") || label_low.starts_with("codex") {
        return Some("CX".to_string());
    }

    let fallback: String = w
        .id
        .as_deref()
        .or(w.label.as_deref())
        .unwrap_or("")
        .chars()
        .filter(|c| c.is_ascii_alphanumeric())
        .take(2)
        .collect::<String>()
        .to_ascii_uppercase();
    if fallback.is_empty() {
        None
    } else {
        Some(fallback)
    }
}

#[allow(clippy::too_many_arguments)]
fn collect_sqlite_provider_usage(
    conn: &Connection,
    now: DateTime<Utc>,
    providers: &mut BTreeMap<String, ProviderMeta>,
    cached_limits: &HashMap<String, CachedProviderLimits>,
    runs_5h: &mut HashMap<String, u32>,
    runs_7d: &mut HashMap<String, u32>,
    last_ok_at: &mut HashMap<String, DateTime<Utc>>,
    active_quota_resets: &mut HashMap<String, ActiveQuotaReset>,
) {
    let cutoff_5h = (now - Duration::hours(5)).to_rfc3339();
    let cutoff_7d = (now - Duration::days(7)).to_rfc3339();

    if table_exists(conn, "orchestration_v2_projection_runs") {
        if let Ok(mut stmt) = conn.prepare(
            "SELECT COALESCE(NULLIF(provider_instance_id, ''), provider) AS pid,
                    provider,
                    SUM(CASE WHEN requested_at >= ?1 THEN 1 ELSE 0 END) AS cnt_5h,
                    COUNT(*) AS cnt_7d,
                    MAX(CASE WHEN status IN ('completed', 'running') THEN requested_at END) AS last_ok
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
                    row.get::<_, Option<String>>(4)?,
                ))
            }) {
                for (pid, prov, c5, c7, ok_str) in rows.flatten() {
                    *runs_5h.entry(pid.clone()).or_insert(0) += c5.max(0) as u32;
                    *runs_7d.entry(pid.clone()).or_insert(0) += c7.max(0) as u32;
                    if let Some(ts) = ok_str
                        .as_deref()
                        .and_then(|s| DateTime::parse_from_rfc3339(s).ok())
                        .map(|dt| dt.with_timezone(&Utc))
                    {
                        last_ok_at
                            .entry(pid.clone())
                            .and_modify(|cur| {
                                if ts > *cur {
                                    *cur = ts;
                                }
                            })
                            .or_insert(ts);
                    }

                    // Do not resurrect providers explicitly disabled/uninstalled in T3 cache
                    if let Some(c) = cached_limits.get(&pid) {
                        if !c.enabled || !c.installed {
                            continue;
                        }
                    }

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
                    let err_utc = ts.with_timezone(&Utc);
                    if let Some(dur) = parse_resets_in_duration(&payload) {
                        let reset_dt = err_utc + dur;
                        if reset_dt > now {
                            active_quota_resets.insert(
                                pid,
                                ActiveQuotaReset {
                                    error_at: err_utc,
                                    resets_at: reset_dt,
                                },
                            );
                        }
                    }
                }
            }
        }
    }
}

fn build_exhausted_windows(
    reset_at: DateTime<Utc>,
    runs_5h: u32,
    runs_7d: u32,
    now: DateTime<Utc>,
) -> Vec<ProviderLimitWindow> {
    let reset_rfc = Some(reset_at.to_rfc3339());
    let countdown = format_countdown(reset_at - now);
    vec![
        ProviderLimitWindow {
            id: "5h".to_string(),
            label: "5h".to_string(),
            used_percent: 100.0,
            resets_at: reset_rfc.clone(),
            is_exact: true,
            detail: format!("Quota reached · resets in {countdown} ({runs_5h} runs in 5h)"),
        },
        ProviderLimitWindow {
            id: "7d".to_string(),
            label: "7d".to_string(),
            used_percent: 100.0,
            resets_at: reset_rfc,
            is_exact: true,
            detail: format!("Quota reached · resets in {countdown} ({runs_7d} runs in 7d)"),
        },
    ]
}

fn build_unprobed_windows(
    runs_5h: u32,
    runs_7d: u32,
    unavailable_msg: Option<&str>,
) -> Vec<ProviderLimitWindow> {
    let hint = unavailable_msg
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("No live limit data yet — refresh limits in T3 Code");
    vec![
        ProviderLimitWindow {
            id: "5h".to_string(),
            label: "5h".to_string(),
            used_percent: 0.0,
            resets_at: None,
            is_exact: false,
            detail: format!(
                "{hint} ({runs_5h} run{} in 5h)",
                if runs_5h == 1 { "" } else { "s" }
            ),
        },
        ProviderLimitWindow {
            id: "7d".to_string(),
            label: "7d".to_string(),
            used_percent: 0.0,
            resets_at: None,
            is_exact: false,
            detail: format!(
                "{hint} ({runs_7d} run{} in 7d)",
                if runs_7d == 1 { "" } else { "s" }
            ),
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
    fn parses_t3_cached_antigravity_multi_bucket_windows_accurately() {
        let now = Utc.with_ymd_and_hms(2026, 12, 4, 21, 0, 0).unwrap();
        let raw = vec![
            CachedUsageWindow {
                id: Some("3p-5h".to_string()),
                label: Some("Claude & GPT (shared) · 5-hour".to_string()),
                kind: Some("session".to_string()),
                used_percent: Some(0.0),
                resets_at: None,
                window_duration_mins: Some(300),
            },
            CachedUsageWindow {
                id: Some("gemini-5h".to_string()),
                label: Some("Gemini · 5-hour".to_string()),
                kind: Some("session".to_string()),
                used_percent: Some(5.69),
                resets_at: Some("2026-12-05T01:16:45.000Z".to_string()),
                window_duration_mins: Some(300),
            },
            CachedUsageWindow {
                id: Some("3p-weekly".to_string()),
                label: Some("Claude & GPT (shared) · Weekly".to_string()),
                kind: Some("weekly".to_string()),
                used_percent: Some(0.0),
                resets_at: None,
                window_duration_mins: Some(10080),
            },
            CachedUsageWindow {
                id: Some("gemini-weekly".to_string()),
                label: Some("Gemini · Weekly".to_string()),
                kind: Some("weekly".to_string()),
                used_percent: Some(40.19),
                resets_at: Some("2026-12-11T09:24:34.000Z".to_string()),
                window_duration_mins: Some(10080),
            },
        ];

        let parsed = parse_cached_usage_windows(&raw, now);
        assert_eq!(parsed.len(), 4);
        assert_eq!(parsed[0].label, "G 5h");
        assert_eq!(parsed[0].used_percent, 6.0);
        assert!(parsed[0].is_exact);
        assert_eq!(parsed[1].label, "3P 5h");
        assert_eq!(parsed[1].used_percent, 0.0);
        assert_eq!(parsed[2].label, "G 7d");
        assert_eq!(parsed[2].used_percent, 40.0);
        assert_eq!(parsed[3].label, "3P 7d");
        assert_eq!(parsed[3].used_percent, 0.0);
    }

    #[test]
    fn expired_cached_window_resets_to_zero() {
        let now = Utc.with_ymd_and_hms(2026, 12, 5, 2, 0, 0).unwrap();
        let raw = vec![CachedUsageWindow {
            id: Some("5h".to_string()),
            label: Some("5-hour".to_string()),
            kind: Some("session".to_string()),
            used_percent: Some(82.0),
            resets_at: Some("2026-12-05T01:00:00.000Z".to_string()),
            window_duration_mins: Some(300),
        }];
        let parsed = parse_cached_usage_windows(&raw, now);
        assert_eq!(parsed.len(), 1);
        assert_eq!(parsed[0].label, "5h");
        assert_eq!(parsed[0].used_percent, 0.0);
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

use crate::types::{ProviderLimitSummary, ProviderLimitWindow};
use chrono::{DateTime, Duration, TimeZone, Utc};
use rusqlite::{Connection, OpenFlags};
use serde::de::{Deserializer, MapAccess, Visitor};
use serde::Deserialize;
use std::cmp::Ordering;
use std::collections::{BTreeMap, HashMap, HashSet};
use std::fmt;
use std::fs::{self, File};
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};
use std::time::SystemTime;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct T3SettingsFile {
    #[serde(default, deserialize_with = "deserialize_ordered_instances")]
    provider_instances: Vec<(String, T3ProviderInstance)>,
}

fn deserialize_ordered_instances<'de, D>(
    deserializer: D,
) -> Result<Vec<(String, T3ProviderInstance)>, D::Error>
where
    D: Deserializer<'de>,
{
    struct OrderedInstancesVisitor;

    impl<'de> Visitor<'de> for OrderedInstancesVisitor {
        type Value = Vec<(String, T3ProviderInstance)>;

        fn expecting(&self, formatter: &mut fmt::Formatter) -> fmt::Result {
            formatter.write_str("a map of provider instances")
        }

        fn visit_map<M>(self, mut access: M) -> Result<Self::Value, M::Error>
        where
            M: MapAccess<'de>,
        {
            let mut entries = Vec::new();
            while let Some((k, v)) = access.next_entry::<String, T3ProviderInstance>()? {
                entries.push((k, v));
            }
            Ok(entries)
        }
    }

    deserializer.deserialize_map(OrderedInstancesVisitor)
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct T3ProviderInstance {
    driver: Option<String>,
    display_name: Option<String>,
    accent_color: Option<String>,
    #[serde(default = "default_enabled")]
    enabled: bool,
    #[serde(default)]
    environment: Vec<ProviderEnvironmentVariable>,
}

#[derive(Debug, Deserialize)]
struct ProviderEnvironmentVariable {
    name: String,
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
    #[serde(default)]
    needs_usage_access: bool,
    #[serde(default)]
    zero_spend_cap: bool,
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
    shared_windows: Vec<ProviderLimitWindow>,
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

#[allow(dead_code)]
pub fn read_provider_limits(data_dir: &Path) -> Vec<ProviderLimitSummary> {
    read_provider_limits_with_conn(data_dir, None)
}

pub fn read_provider_limits_with_conn(
    data_dir: &Path,
    shared_conn: Option<&Connection>,
) -> Vec<ProviderLimitSummary> {
    let now = Utc::now();
    read_provider_limits_at(data_dir, now, shared_conn)
}

fn read_provider_limits_at(
    data_dir: &Path,
    now: DateTime<Utc>,
    shared_conn: Option<&Connection>,
) -> Vec<ProviderLimitSummary> {
    let mut providers: BTreeMap<String, ProviderMeta> = BTreeMap::new();
    let mut cached_limits: HashMap<String, CachedProviderLimits> = HashMap::new();
    let mut configured_order: HashMap<String, usize> = HashMap::new();
    let mut disabled = HashSet::new();
    let mut may_use_default_codex_home =
        data_dir == crate::t3_sqlite::resolve_t3_userdata_dir(None);

    // 1. Primary source of truth: T3 Code's live provider cache files in `<T3_HOME>/caches/*.json`
    //    (contains exact server-probed `usageLimits.windows` for Antigravity, Claude, Codex, etc.)
    if let Some(caches_dir) = resolve_caches_dir(data_dir) {
        load_t3_cached_provider_limits(&caches_dir, now, &mut providers, &mut cached_limits);
    }

    // 2. Merge configured provider instances from T3 Code's `settings.json` while preserving
    //    their exact declaration order so multi-account pills never jump around.
    let settings_path = data_dir.join("settings.json");
    if let Ok(raw) = fs::read_to_string(&settings_path) {
        if let Ok(parsed) = serde_json::from_str::<T3SettingsFile>(&raw) {
            for (order_idx, (id, inst)) in parsed.provider_instances.into_iter().enumerate() {
                if !inst.enabled {
                    providers.remove(&id);
                    disabled.insert(id);
                    continue;
                }
                configured_order.insert(id.clone(), order_idx);

                let driver = inst.driver.unwrap_or_else(|| infer_driver(&id));
                if id == "codex"
                    && (driver != "codex"
                        || inst.environment.iter().any(|v| v.name == "CODEX_HOME"))
                {
                    may_use_default_codex_home = false;
                }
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

    if let Some(conn) = shared_conn {
        collect_sqlite_provider_usage(
            conn,
            now,
            &mut providers,
            &cached_limits,
            &mut runs_5h,
            &mut runs_7d,
            &mut last_ok_at,
            &mut active_quota_resets,
        );
    } else {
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
    }

    providers.retain(|id, _| !disabled.contains(id));

    // Local Codex logs belong to the default home. Named instances can use other accounts.
    let may_use_local_codex = !disabled.contains("codex")
        && may_use_default_codex_home
        && cached_limits.get("codex").is_none_or(|c| {
            c.enabled
                && c.installed
                && c.windows.is_empty()
                && c.shared_windows.is_empty()
                && c.unavailable_reason.as_deref() != Some("unsupported")
        });
    let codex_windows = if may_use_local_codex {
        read_latest_codex_rate_limits(now)
    } else {
        Vec::new()
    };
    if !codex_windows.is_empty() && !providers.contains_key("codex") {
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

    // 5. Build exact ProviderLimitSummary entries (NEVER fabricate fake percentages from run counts,
    //    and NEVER overwrite individual provider windows with a shared third-party pool's percentage)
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
                    .filter(|c| c.windows.iter().any(|w| w.is_exact))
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
                    && c.shared_windows.is_empty()
                    && c.unavailable_reason.as_deref() == Some("unsupported")
                {
                    continue;
                }
            }
        }

        let shared_windows = cache.map(|c| c.shared_windows.clone()).unwrap_or_default();

        let base_windows = if let Some(c) = cache.filter(|c| !c.windows.is_empty()) {
            Some(c.windows.clone())
        } else if meta.id == "codex" && meta.driver == "codex" && !codex_windows.is_empty() {
            Some(codex_windows.clone())
        } else {
            None
        };

        let windows = base_windows.unwrap_or_else(|| {
            build_unprobed_windows(
                runs_5h.get(&meta.id).copied().unwrap_or(0),
                runs_7d.get(&meta.id).copied().unwrap_or(0),
                cache.and_then(|c| c.unavailable_message.as_deref()),
            )
        });

        // Only mark the provider exhausted when one of its own individual windows is exhausted
        // (never because a separate shared third-party pool is high).
        let effective_quota_reached = sqlite_quota_active.is_some()
            || windows
                .iter()
                .any(|w| w.is_exact && w.used_percent >= 100.0);

        results.push(ProviderLimitSummary {
            id: meta.id,
            driver: meta.driver,
            label: meta.label,
            short_label: meta.short_label,
            accent_color: meta.accent_color,
            quota_reached: effective_quota_reached,
            rate_limit_resets_at: sqlite_quota_active.map(|r| r.resets_at.to_rfc3339()),
            windows,
            shared_windows,
        });
    }

    // 6. Deterministic, rock-solid ordering that NEVER jumps when live percentages change:
    //    1) Configured `settings.json` providerInstances in their exact declaration order
    //    2) Remaining discovered providers (exact/probed first, then driver + natural ID order)
    results.sort_by(|a, b| {
        let a_order = configured_order.get(&a.id).copied().unwrap_or(usize::MAX);
        let b_order = configured_order.get(&b.id).copied().unwrap_or(usize::MAX);
        let a_exact = a.windows.iter().any(|w| w.is_exact);
        let b_exact = b.windows.iter().any(|w| w.is_exact);

        a_order
            .cmp(&b_order)
            .then_with(|| b_exact.cmp(&a_exact))
            .then_with(|| a.driver.cmp(&b.driver))
            .then_with(|| natural_cmp(&a.id, &b.id))
    });

    // 7. Disambiguate duplicate display labels and short labels in this stable order so e.g.
    //    two "Antigravity" instances appear as "Antigravity" and "Antigravity 2" (AG / AG2)
    //    and never swap identities when their usage changes.
    disambiguate_labels(&mut results);

    results
}

fn disambiguate_labels(results: &mut [ProviderLimitSummary]) {
    let mut full_counts: HashMap<String, usize> = HashMap::new();
    let mut short_counts: HashMap<String, usize> = HashMap::new();
    for item in results.iter() {
        *full_counts.entry(item.label.clone()).or_insert(0) += 1;
        *short_counts.entry(item.short_label.clone()).or_insert(0) += 1;
    }

    let mut used_shorts: std::collections::HashSet<String> = results
        .iter()
        .filter(|item| short_counts.get(&item.short_label).copied().unwrap_or(0) == 1)
        .map(|item| item.short_label.clone())
        .collect();

    let mut full_seen: HashMap<String, usize> = HashMap::new();
    let mut short_seen: HashMap<String, usize> = HashMap::new();
    for item in results.iter_mut() {
        if full_counts.get(&item.label).copied().unwrap_or(0) > 1 {
            let n = full_seen.entry(item.label.clone()).or_insert(0);
            *n += 1;
            if *n > 1 {
                // Prefer an explicit trailing numeric suffix from the instance ID (e.g. antigravity_2 -> "Antigravity 2")
                let suffix_num = item.id.split(['-', '_']).next_back().filter(|s| {
                    !s.is_empty() && s.len() <= 3 && s.chars().all(|c| c.is_ascii_digit())
                });
                if let Some(num) = suffix_num {
                    item.label = format!("{} {}", item.label, num);
                } else {
                    item.label = format!("{} {}", item.label, n);
                }
            }
        }

        if short_counts.get(&item.short_label).copied().unwrap_or(0) > 1 {
            let base = item.short_label.clone();
            let n = short_seen.entry(base.clone()).or_insert(0);
            *n += 1;
            if *n == 1 && !used_shorts.contains(&base) {
                used_shorts.insert(base);
            } else {
                let mut suffix = *n;
                loop {
                    let candidate = format!("{base}{suffix}");
                    if used_shorts.insert(candidate.clone()) {
                        item.short_label = candidate;
                        break;
                    }
                    suffix += 1;
                }
            }
        }
    }
}

fn natural_cmp(a: &str, b: &str) -> Ordering {
    let mut ai = a.chars().peekable();
    let mut bi = b.chars().peekable();

    while ai.peek().is_some() && bi.peek().is_some() {
        let a_digit = ai.peek().is_some_and(|c| c.is_ascii_digit());
        let b_digit = bi.peek().is_some_and(|c| c.is_ascii_digit());
        if a_digit && b_digit {
            let mut an = String::new();
            while let Some(&c) = ai.peek() {
                if c.is_ascii_digit() {
                    an.push(c);
                    ai.next();
                } else {
                    break;
                }
            }
            let mut bn = String::new();
            while let Some(&c) = bi.peek() {
                if c.is_ascii_digit() {
                    bn.push(c);
                    bi.next();
                } else {
                    break;
                }
            }
            let av = an.parse::<u64>().unwrap_or(0);
            let bv = bn.parse::<u64>().unwrap_or(0);
            match av.cmp(&bv).then_with(|| an.len().cmp(&bn.len())) {
                Ordering::Equal => continue,
                non_eq => return non_eq,
            }
        } else {
            let ac = ai.next().unwrap().to_ascii_lowercase();
            let bc = bi.next().unwrap().to_ascii_lowercase();
            match ac.cmp(&bc) {
                Ordering::Equal => continue,
                non_eq => return non_eq,
            }
        }
    }

    a.len().cmp(&b.len()).then_with(|| a.cmp(b))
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
    child.is_dir().then_some(child)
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

        let (checked_at, windows, shared_windows, unavailable_reason, unavailable_message) =
            if let Some(ul) = file.usage_limits {
                let checked = ul
                    .checked_at
                    .as_deref()
                    .and_then(|s| DateTime::parse_from_rfc3339(s).ok())
                    .map(|dt| dt.with_timezone(&Utc));
                let (mut indiv, mut shared) = parse_cached_usage_windows(&ul.windows, now);
                for window in indiv.iter_mut().chain(shared.iter_mut()) {
                    window.checked_at = checked.map(|dt| dt.to_rfc3339());
                }
                let (reason, msg) = match ul.unavailable {
                    Some(u) => (u.reason, u.message),
                    None => (None, None),
                };
                let msg = msg.or_else(|| {
                    if ul.needs_usage_access {
                        Some("Enable usage access for this provider in T3 Code".to_string())
                    } else if ul.zero_spend_cap {
                        Some("Monthly spend cap is zero".to_string())
                    } else {
                        None
                    }
                });
                (checked, indiv, shared, reason, msg)
            } else {
                (None, Vec::new(), Vec::new(), None, None)
            };

        cached_limits.insert(
            id.clone(),
            CachedProviderLimits {
                checked_at,
                windows,
                shared_windows,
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

fn is_shared_window(w: &CachedUsageWindow) -> bool {
    let id_low = w.id.as_deref().unwrap_or("").to_ascii_lowercase();
    if id_low.starts_with("3p-")
        || id_low.starts_with("3p_")
        || id_low.starts_with("shared-")
        || id_low.starts_with("shared_")
        || id_low.contains("shared")
    {
        return true;
    }
    let label_low = w.label.as_deref().unwrap_or("").to_ascii_lowercase();
    label_low.contains("shared")
}

fn extract_pool_name(label: Option<&str>) -> Option<String> {
    let raw = label?.trim();
    if raw.is_empty() {
        return None;
    }
    let first = if let Some((head, _)) = raw.split_once(" · ") {
        head.trim()
    } else if let Some((head, _)) = raw.split_once('·') {
        head.trim()
    } else {
        return None;
    };
    if first.is_empty() {
        return None;
    }
    let low = first.to_ascii_lowercase();
    if matches!(
        low.as_str(),
        "5h" | "5-hour" | "7d" | "weekly" | "daily" | "24h" | "session"
    ) {
        return None;
    }
    Some(first.to_string())
}

fn parse_cached_usage_windows(
    raw_windows: &[CachedUsageWindow],
    now: DateTime<Utc>,
) -> (Vec<ProviderLimitWindow>, Vec<ProviderLimitWindow>) {
    let mut windows = Vec::with_capacity(raw_windows.len());
    let mut periods = HashMap::new();
    let mut ids = HashSet::new();

    for (index, raw) in raw_windows.iter().enumerate() {
        let id = raw
            .id
            .as_deref()
            .map(str::trim)
            .filter(|id| !id.is_empty())
            .map_or_else(|| format!("window-{index}"), str::to_owned);
        if !ids.insert(id.clone()) {
            continue;
        }

        let is_shared = is_shared_window(raw);
        let (rank, period) = cached_window_period(raw);
        *periods.entry((is_shared, period.clone())).or_insert(0) += 1;

        let name = raw
            .label
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty());
        let reset = raw
            .resets_at
            .as_deref()
            .and_then(|s| DateTime::parse_from_rfc3339(s).ok())
            .map(|dt| dt.with_timezone(&Utc));
        let expired = reset.is_some_and(|dt| dt <= now);
        let used = raw
            .used_percent
            .filter(|v| !expired && (0.0..=100.0).contains(v));
        let window_name = name.unwrap_or(&period);
        let identity = if window_name == period {
            window_name.to_string()
        } else {
            format!("{window_name} ({period})")
        };
        let detail = if expired {
            format!("{identity} · Window reset. Waiting for a fresh reading")
        } else if used.is_none() {
            format!("{identity} · Quota percentage unavailable")
        } else {
            identity
        };

        windows.push((
            rank,
            name,
            ProviderLimitWindow {
                id,
                label: period,
                used_percent: used.unwrap_or_default(),
                checked_at: None,
                window_duration_mins: raw.window_duration_mins.or_else(|| match raw.kind.as_deref() {
                    Some("weekly") => Some(7 * 24 * 60),
                    _ => None,
                }),
                resets_at: reset.filter(|dt| *dt > now).map(|dt| dt.to_rfc3339()),
                is_exact: used.is_some(),
                detail,
                pool: extract_pool_name(raw.label.as_deref()),
                is_shared,
            },
        ));
    }

    // Keep the provider's order within each period. Windows with the same duration
    // can cover different models or budgets and must keep their own percentages.
    windows.sort_by_key(|(rank, _, _)| *rank);
    let (individual, shared): (Vec<_>, Vec<_>) = windows
        .into_iter()
        .map(|(rank, name, mut window)| {
            if let Some(name) = name {
                let same_period = periods.get(&(window.is_shared, window.label.clone()));
                if rank >= 2 || same_period.is_some_and(|count| *count > 1) {
                    window.label = name.to_owned();
                }
            }
            window
        })
        .partition(|window| !window.is_shared);

    if individual.is_empty() {
        (shared, Vec::new())
    } else {
        (individual, shared)
    }
}

fn cached_window_period(window: &CachedUsageWindow) -> (u8, String) {
    let duration = window.window_duration_mins.filter(|mins| *mins > 0);
    let label =
        |fallback: &str| duration.map_or_else(|| fallback.to_string(), format_window_minutes);
    match window.kind.as_deref() {
        Some("session") => (0, label("Session")),
        Some("weekly") => (1, label("7d")),
        Some("monthly") => (2, "Monthly".to_string()),
        Some(_) => (3, label("Quota")),
        None => {
            let id = window
                .id
                .as_deref()
                .unwrap_or_default()
                .to_ascii_lowercase();
            if id == "5h" || id.ends_with("-5h") {
                (0, label("5h"))
            } else if id == "7d" || id.contains("weekly") {
                (1, label("7d"))
            } else {
                (3, label("Quota"))
            }
        }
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
        if let Ok(mut stmt) = conn.prepare_cached(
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

    // Detect active provider-level quota-reached / rate-limit terminal errors with reset countdowns.
    // Filtering strictly on `ti.type = 'error' AND ti.status = 'failed'` allows SQLite to use
    // T3 Code's partial index (`orchestration_v2_projection_turn_items_failed_error_idx`) instead
    // of full-scanning the entire `turn_items` table, while also ignoring failed tool executions.
    if table_exists(conn, "orchestration_v2_projection_turn_items")
        && table_exists(conn, "orchestration_v2_projection_runs")
    {
        if let Ok(mut stmt) = conn.prepare_cached(
            "SELECT COALESCE(NULLIF(r.provider_instance_id, ''), r.provider) AS pid,
                    ti.updated_at,
                    ti.payload_json
             FROM orchestration_v2_projection_turn_items ti
             INNER JOIN orchestration_v2_projection_runs r ON r.run_id = ti.run_id
             WHERE ti.type = 'error'
               AND ti.status = 'failed'
               AND ti.updated_at >= ?1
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

fn build_unprobed_windows(
    runs_5h: u32,
    runs_7d: u32,
    unavailable_msg: Option<&str>,
) -> Vec<ProviderLimitWindow> {
    let hint = unavailable_msg
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("No live limit data yet");
    vec![ProviderLimitWindow {
        id: "unavailable".to_string(),
        window_duration_mins: None,
        checked_at: None,
        label: "Quota".to_string(),
        used_percent: 0.0,
        resets_at: None,
        is_exact: false,
        detail: format!("{hint} · {runs_5h} runs in 5h · {runs_7d} runs in 7d"),
        pool: None,
        is_shared: false,
    }]
}

#[derive(Clone)]
struct CachedCodexLine {
    path: PathBuf,
    mtime: SystemTime,
    len: u64,
    line: Option<String>,
}

static CODEX_LINE_CACHE: OnceLock<Mutex<Option<CachedCodexLine>>> = OnceLock::new();

fn read_latest_codex_rate_limits(now: DateTime<Utc>) -> Vec<ProviderLimitWindow> {
    let Some(codex_home) = std::env::var_os("CODEX_HOME")
        .filter(|path| !path.is_empty())
        .map(PathBuf::from)
        .or_else(|| dirs::home_dir().map(|home| home.join(".codex")))
    else {
        return Vec::new();
    };
    let sessions_root = codex_home.join("sessions");
    if !sessions_root.is_dir() {
        return Vec::new();
    }

    let mut jsonl_files: Vec<(SystemTime, u64, PathBuf)> = Vec::new();
    collect_recent_jsonl(&sessions_root, 0, &mut jsonl_files);
    jsonl_files.sort_by(|a, b| b.0.cmp(&a.0));

    let cache_mutex = CODEX_LINE_CACHE.get_or_init(|| Mutex::new(None));

    // Check if our previously matched newest file is still unchanged on disk
    if let Some((newest_mtime, newest_len, newest_path)) = jsonl_files.first() {
        if let Ok(guard) = cache_mutex.lock() {
            if let Some(cached) = guard.as_ref() {
                if cached.path == *newest_path
                    && cached.mtime == *newest_mtime
                    && cached.len == *newest_len
                {
                    if let Some(line) = cached.line.as_deref() {
                        if let Some(windows) = parse_codex_rate_limit_line(line, now) {
                            return windows;
                        }
                    }
                    return Vec::new();
                }
            }
        }
    }

    let newest_stamp = jsonl_files
        .first()
        .map(|(mtime, len, path)| (path.clone(), *mtime, *len));

    let mut matched_line: Option<String> = None;
    let mut matched_windows = Vec::new();
    for (_, len, path) in jsonl_files.into_iter().take(6) {
        if let Some((line, windows)) = find_latest_codex_rate_limit_in_file(&path, len, now) {
            matched_line = Some(line);
            matched_windows = windows;
            break;
        }
    }

    if let Some((path, mtime, len)) = newest_stamp {
        if let Ok(mut guard) = cache_mutex.lock() {
            *guard = Some(CachedCodexLine {
                path,
                mtime,
                len,
                line: matched_line,
            });
        }
    }

    matched_windows
}

/// Scans a Codex JSONL file from the end in progressively larger tail chunks (256 KiB first)
/// so multi-megabyte session logs don't need to be read into memory just to grab the latest
/// `rate_limits` record near EOF.
fn find_latest_codex_rate_limit_in_file(
    path: &Path,
    file_len: u64,
    now: DateTime<Utc>,
) -> Option<(String, Vec<ProviderLimitWindow>)> {
    const INITIAL_TAIL_BYTES: u64 = 256 * 1024;

    let mut file = File::open(path).ok()?;
    let scan_buf = |buf: &[u8], skip_first_partial: bool| -> Option<(String, Vec<ProviderLimitWindow>)> {
        let text = String::from_utf8_lossy(buf);
        let mut lines = text.lines();
        if skip_first_partial {
            let _ = lines.next();
        }
        for line in lines.rev() {
            if !line.contains("rate_limits") {
                continue;
            }
            if let Some(windows) = parse_codex_rate_limit_line(line, now) {
                return Some((line.to_string(), windows));
            }
        }
        None
    };

    if file_len <= INITIAL_TAIL_BYTES {
        let mut buf = Vec::with_capacity(file_len as usize);
        file.read_to_end(&mut buf).ok()?;
        return scan_buf(&buf, false);
    }

    // Fast path: inspect the last 256 KiB first
    file.seek(SeekFrom::End(-(INITIAL_TAIL_BYTES as i64))).ok()?;
    let mut tail = Vec::with_capacity(INITIAL_TAIL_BYTES as usize);
    file.read_to_end(&mut tail).ok()?;
    if let Some(found) = scan_buf(&tail, true) {
        return Some(found);
    }

    // Fallback: inspect the remainder of the file if no rate_limits appeared in the tail
    file.seek(SeekFrom::Start(0)).ok()?;
    let mut full = Vec::with_capacity(file_len as usize);
    file.read_to_end(&mut full).ok()?;
    scan_buf(&full, false)
}

fn collect_recent_jsonl(dir: &Path, depth: usize, out: &mut Vec<(SystemTime, u64, PathBuf)>) {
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
                    out.push((mtime, meta.len(), p));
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
    if rl
        .get("rate_limit_id")
        .and_then(|id| id.as_str())
        .is_some_and(|id| id != "codex")
    {
        return None;
    }

    let mut windows = Vec::new();
    for (key, fallback) in [("primary", "Primary"), ("secondary", "Secondary")] {
        let Some(win) = rl.get(key) else { continue };
        let Some(used) = win
            .get("used_percent")
            .and_then(|x| x.as_f64())
            .filter(|v| (0.0..=100.0).contains(v))
        else {
            continue;
        };
        let duration = win
            .get("window_minutes")
            .and_then(|x| x.as_u64())
            .filter(|mins| *mins > 0);
        let label = duration.map_or_else(|| fallback.to_string(), format_window_minutes);
        let resets_epoch = win.get("resets_at").and_then(|x| x.as_i64());
        let reset_dt = resets_epoch.and_then(|sec| Utc.timestamp_opt(sec, 0).single());

        let expired = reset_dt.is_some_and(|dt| dt <= now);
        let detail = if expired {
            format!("{label} · Window reset. Waiting for a fresh reading")
        } else {
            format!("Codex {label} quota")
        };

        windows.push(ProviderLimitWindow {
            id: key.to_string(),
            label,
            used_percent: if expired { 0.0 } else { used },
            window_duration_mins: duration,
            checked_at: v.get("timestamp").and_then(|t| t.as_str()).map(str::to_owned),
            resets_at: reset_dt.filter(|dt| *dt > now).map(|dt| dt.to_rfc3339()),
            is_exact: !expired,
            detail,
            pool: None,
            is_shared: false,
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

fn driver_short_code(driver: &str) -> Option<&'static str> {
    match driver {
        "antigravity" => Some("AG"),
        "claudeAgent" | "claude" => Some("CL"),
        "codex" => Some("CX"),
        "grok" => Some("GK"),
        "cursor" => Some("CR"),
        _ => None,
    }
}

fn driver_default_name(driver: &str) -> Option<&'static str> {
    match driver {
        "antigravity" => Some("Antigravity"),
        "claudeAgent" | "claude" => Some("Claude"),
        "codex" => Some("Codex"),
        "grok" => Some("Grok"),
        "cursor" => Some("Cursor"),
        _ => None,
    }
}

fn truncate_short_label(text: &str, max_chars: usize) -> String {
    let chars: Vec<char> = text.chars().collect();
    if chars.len() <= max_chars {
        return text.to_string();
    }
    let truncated: String = chars.into_iter().take(max_chars).collect();
    truncated.trim_end_matches([' ', '-', '_']).to_string()
}

fn make_short_label(id: &str, label: &str, driver: &str) -> String {
    const MAX_SHORT_LABEL_CHARS: usize = 12;
    let trimmed = label.trim();
    let code = driver_short_code(driver);
    let default_name = driver_default_name(driver);

    // 1. Generic default driver name (e.g. "Antigravity", "Claude", "Codex"): keep crisp 2-letter
    //    codes ("AG", "AG2", "CL", "CX") while still honoring numeric suffixes on the instance ID.
    let is_generic_default = trimmed.is_empty()
        || default_name
            .map(|d| trimmed.eq_ignore_ascii_case(d))
            .unwrap_or(false);

    if is_generic_default {
        if let Some(last) = id.split(['-', '_']).next_back() {
            if !last.is_empty() && last.len() <= 3 && last.chars().all(|c| c.is_ascii_digit()) {
                return if let Some(prefix) = code {
                    if last.len() == 1 {
                        format!("{prefix}{last}")
                    } else {
                        format!("{prefix}-{last}")
                    }
                } else {
                    last.to_string()
                };
            }
        }
        return code.map(str::to_string).unwrap_or_else(|| {
            trimmed
                .chars()
                .filter(|c| c.is_ascii_alphanumeric())
                .take(2)
                .collect::<String>()
                .to_ascii_uppercase()
        });
    }

    // 2. Verbose driver-prefixed names (e.g. "Antigravity-375", "Antigravity 2", "Antigravity Work",
    //    "Claude Personal"): shorten the driver word to its compact code so it stays readable on the pill.
    if let (Some(full_name), Some(prefix)) = (default_name, code) {
        if trimmed.len() > full_name.len()
            && trimmed
                .get(..full_name.len())
                .is_some_and(|head| head.eq_ignore_ascii_case(full_name))
        {
            let rest = &trimmed[full_name.len()..];
            if matches!(rest.chars().next(), Some(' ' | '-' | '_')) {
                let suffix = rest.trim_start_matches([' ', '-', '_']).trim();
                if !suffix.is_empty() {
                    if suffix.len() == 1 && suffix.chars().all(|c| c.is_ascii_digit()) {
                        return format!("{prefix}{suffix}");
                    }
                    let combined = format!("{prefix}-{suffix}");
                    return truncate_short_label(&combined, MAX_SHORT_LABEL_CHARS);
                }
            }
        }
    }

    // 3. Custom user-defined displayName (e.g. "AG-mm", "AG-mm-2", "AG-375", "AG-saim0", "Work"):
    //    show the user's chosen name directly on the HUD pill.
    truncate_short_label(trimmed, MAX_SHORT_LABEL_CHARS)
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
    fn separates_antigravity_individual_and_shared_weekly_pools() {
        let now = Utc.with_ymd_and_hms(2026, 12, 6, 9, 10, 0).unwrap();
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
                used_percent: Some(16.58),
                resets_at: Some("2026-12-06T09:49:56Z".to_string()),
                window_duration_mins: Some(300),
            },
            CachedUsageWindow {
                id: Some("3p-weekly".to_string()),
                label: Some("Claude & GPT (shared) · Weekly".to_string()),
                kind: Some("weekly".to_string()),
                used_percent: Some(50.0),
                resets_at: Some("2026-12-11T06:26:20Z".to_string()),
                window_duration_mins: Some(10080),
            },
            CachedUsageWindow {
                id: Some("gemini-weekly".to_string()),
                label: Some("Gemini · Weekly".to_string()),
                kind: Some("weekly".to_string()),
                used_percent: Some(12.23),
                resets_at: Some("2026-12-12T22:49:19Z".to_string()),
                window_duration_mins: Some(10080),
            },
        ];

        let (individual, shared) = parse_cached_usage_windows(&raw, now);

        // Primary windows must ONLY reflect individual Gemini limits (17% 5h, 12% 7d) — NEVER 50% shared!
        assert_eq!(individual.len(), 2);
        assert_eq!(individual[0].label, "5h");
        assert_eq!(individual[0].used_percent, 16.58);
        assert_eq!(individual[0].pool.as_deref(), Some("Gemini"));
        assert!(!individual[0].is_shared);
        assert_eq!(individual[1].label, "7d");
        assert_eq!(individual[1].used_percent, 12.23);
        assert_eq!(individual[1].pool.as_deref(), Some("Gemini"));
        assert!(!individual[1].is_shared);

        // Shared third-party pool stays cleanly separated with its exact 50% weekly figure.
        assert_eq!(shared.len(), 2);
        assert_eq!(shared[0].label, "5h");
        assert_eq!(shared[0].used_percent, 0.0);
        assert_eq!(shared[0].pool.as_deref(), Some("Claude & GPT (shared)"));
        assert!(shared[0].is_shared);
        assert_eq!(shared[1].label, "7d");
        assert_eq!(shared[1].used_percent, 50.0);
        assert_eq!(shared[1].pool.as_deref(), Some("Claude & GPT (shared)"));
        assert!(shared[1].is_shared);
    }

    #[test]
    fn shared_only_provider_falls_back_to_showing_shared_windows() {
        let now = Utc.with_ymd_and_hms(2026, 12, 6, 9, 10, 0).unwrap();
        let raw = vec![CachedUsageWindow {
            id: Some("3p-weekly".to_string()),
            label: Some("Claude & GPT (shared) · Weekly".to_string()),
            kind: Some("weekly".to_string()),
            used_percent: Some(50.0),
            resets_at: Some("2026-12-11T06:26:20Z".to_string()),
            window_duration_mins: Some(10080),
        }];

        let (windows, shared) = parse_cached_usage_windows(&raw, now);
        assert_eq!(windows.len(), 1);
        assert!(windows[0].is_shared);
        assert_eq!(windows[0].used_percent, 50.0);
        assert!(shared.is_empty());
    }

    #[test]
    fn expired_cached_window_waits_for_a_fresh_reading() {
        let now = Utc.with_ymd_and_hms(2026, 12, 5, 2, 0, 0).unwrap();
        let raw = vec![CachedUsageWindow {
            id: Some("5h".to_string()),
            label: Some("5-hour".to_string()),
            kind: Some("session".to_string()),
            used_percent: Some(82.0),
            resets_at: Some("2026-12-05T01:00:00.000Z".to_string()),
            window_duration_mins: Some(300),
        }];
        let (parsed, shared) = parse_cached_usage_windows(&raw, now);
        assert_eq!(parsed.len(), 1);
        assert_eq!(parsed[0].label, "5h");
        assert!(!parsed[0].is_exact);
        assert!(parsed[0].detail.contains("Waiting for a fresh reading"));
        assert!(shared.is_empty());
    }

    #[test]
    fn keeps_model_and_budget_limits_with_the_same_period_separate() {
        let now = Utc.with_ymd_and_hms(2026, 12, 6, 9, 0, 0).unwrap();
        let fixtures = [
            (
                r#"[
                    {"id":"seven_day","kind":"weekly","label":"Weekly","usedPercent":69.5,"windowDurationMins":10080},
                    {"id":"seven_day_sonnet","kind":"weekly","label":"Weekly · Sonnet","usedPercent":99.96,"windowDurationMins":10080},
                    {"id":"extra_usage","kind":"monthly","label":"Monthly spend","usedPercent":40}
                ]"#,
                vec![
                    ("seven_day", "Weekly", 69.5),
                    ("seven_day_sonnet", "Weekly · Sonnet", 99.96),
                    ("extra_usage", "Monthly spend", 40.0),
                ],
            ),
            (
                r#"[
                    {"id":"autoPercentUsed","kind":"monthly","label":"Cursor Models","usedPercent":35},
                    {"id":"apiPercentUsed","kind":"monthly","label":"Other Models","usedPercent":74}
                ]"#,
                vec![
                    ("autoPercentUsed", "Cursor Models", 35.0),
                    ("apiPercentUsed", "Other Models", 74.0),
                ],
            ),
            (
                r#"[
                    {"id":"go_rolling","kind":"session","label":"Go · Session","usedPercent":3,"windowDurationMins":300},
                    {"id":"go_weekly","kind":"weekly","label":"Go · Weekly","usedPercent":4,"windowDurationMins":10080},
                    {"id":"go_monthly","kind":"monthly","label":"Go · Monthly","usedPercent":5},
                    {"id":"console","kind":"other","label":"Console budget","usedPercent":27}
                ]"#,
                vec![
                    ("go_rolling", "5h", 3.0),
                    ("go_weekly", "7d", 4.0),
                    ("go_monthly", "Go · Monthly", 5.0),
                    ("console", "Console budget", 27.0),
                ],
            ),
            (
                r#"[{"id":"weekly_credits","kind":"other","label":"Credits","usedPercent":44,"windowDurationMins":2880}]"#,
                vec![("weekly_credits", "Credits", 44.0)],
            ),
        ];

        for (json, expected) in fixtures {
            let raw = serde_json::from_str::<Vec<CachedUsageWindow>>(json).unwrap();
            let (individual, shared) = parse_cached_usage_windows(&raw, now);
            assert!(shared.is_empty());
            assert!(individual.iter().all(|window| window.is_exact));
            let actual: Vec<_> = individual
                .iter()
                .map(|w| (w.id.as_str(), w.label.as_str(), w.used_percent))
                .collect();
            assert_eq!(actual, expected);
        }
    }

    #[test]
    fn preserves_settings_order_and_disambiguates_duplicate_labels() {
        let tmp = std::env::temp_dir().join(format!("t3-peek-limits-test-{}", std::process::id()));
        let _ = fs::remove_dir_all(&tmp);
        let userdata = tmp.join("userdata");
        let caches = tmp.join("caches");
        fs::create_dir_all(&userdata).unwrap();
        fs::create_dir_all(&caches).unwrap();

        fs::write(
            userdata.join("settings.json"),
            r##"{
                "providerInstances": {
                    "antigravity": { "driver": "antigravity", "enabled": true },
                    "antigravity_2": { "driver": "antigravity", "displayName": "Antigravity", "accentColor": "#9a25eb", "enabled": true },
                    "antigravity_antigravity_375": { "driver": "antigravity", "displayName": "Antigravity-375", "accentColor": "#ff0000", "enabled": true }
                }
            }"##,
        )
        .unwrap();

        fs::write(
            caches.join("antigravity.json"),
            r##"{
                "instanceId": "antigravity",
                "driver": "antigravity",
                "displayName": "Antigravity",
                "enabled": true,
                "installed": true,
                "status": "ready",
                "usageLimits": {
                    "checkedAt": "2026-12-06T09:03:53Z",
                    "windows": [
                        { "id": "3p-5h", "label": "Claude & GPT (shared) · 5-hour", "kind": "session", "usedPercent": 0, "windowDurationMins": 300 },
                        { "id": "gemini-5h", "label": "Gemini · 5-hour", "kind": "session", "usedPercent": 16.58, "resetsAt": "2026-12-06T09:49:56Z", "windowDurationMins": 300 },
                        { "id": "3p-weekly", "label": "Claude & GPT (shared) · Weekly", "kind": "weekly", "usedPercent": 50, "resetsAt": "2026-12-11T06:26:20Z", "windowDurationMins": 10080 },
                        { "id": "gemini-weekly", "label": "Gemini · Weekly", "kind": "weekly", "usedPercent": 12.23, "resetsAt": "2026-12-12T22:49:19Z", "windowDurationMins": 10080 }
                    ]
                }
            }"##,
        )
        .unwrap();

        fs::write(
            caches.join("antigravity_2.json"),
            r##"{
                "instanceId": "antigravity_2",
                "driver": "antigravity",
                "displayName": "Antigravity",
                "accentColor": "#9a25eb",
                "enabled": true,
                "installed": true,
                "status": "ready",
                "usageLimits": {
                    "checkedAt": "2026-12-06T09:06:35Z",
                    "windows": [
                        { "id": "3p-5h", "label": "Claude & GPT (shared) · 5-hour", "kind": "session", "usedPercent": 0, "windowDurationMins": 300 },
                        { "id": "gemini-5h", "label": "Gemini · 5-hour", "kind": "session", "usedPercent": 0, "windowDurationMins": 300 },
                        { "id": "3p-weekly", "label": "Claude & GPT (shared) · Weekly", "kind": "weekly", "usedPercent": 0, "windowDurationMins": 10080 },
                        { "id": "gemini-weekly", "label": "Gemini · Weekly", "kind": "weekly", "usedPercent": 0, "windowDurationMins": 10080 }
                    ]
                }
            }"##,
        )
        .unwrap();

        fs::write(
            caches.join("antigravity_antigravity_375.json"),
            r##"{
                "instanceId": "antigravity_antigravity_375",
                "driver": "antigravity",
                "displayName": "Antigravity-375",
                "accentColor": "#ff0000",
                "enabled": true,
                "installed": true,
                "status": "ready",
                "usageLimits": {
                    "checkedAt": "2026-12-06T09:03:53Z",
                    "windows": [
                        { "id": "3p-5h", "label": "Claude & GPT (shared) · 5-hour", "kind": "session", "usedPercent": 0, "windowDurationMins": 300 },
                        { "id": "gemini-5h", "label": "Gemini · 5-hour", "kind": "session", "usedPercent": 7.3, "resetsAt": "2026-12-06T12:51:22Z", "windowDurationMins": 300 },
                        { "id": "3p-weekly", "label": "Claude & GPT (shared) · Weekly", "kind": "weekly", "usedPercent": 0, "windowDurationMins": 10080 },
                        { "id": "gemini-weekly", "label": "Gemini · Weekly", "kind": "weekly", "usedPercent": 80.0, "resetsAt": "2026-12-12T21:51:22Z", "windowDurationMins": 10080 }
                    ]
                }
            }"##,
        )
        .unwrap();

        let now = Utc.with_ymd_and_hms(2026, 12, 6, 9, 10, 0).unwrap();
        let results = read_provider_limits_at(&userdata, now, None);
        let _ = fs::remove_dir_all(&tmp);

        // Even though 375 has 80% weekly usage, order MUST stay stable: AG -> AG2 -> 375
        let ags: Vec<&ProviderLimitSummary> = results
            .iter()
            .filter(|p| p.driver == "antigravity")
            .collect();
        assert_eq!(ags.len(), 3);

        assert_eq!(ags[0].id, "antigravity");
        assert_eq!(ags[0].label, "Antigravity");
        assert_eq!(ags[0].short_label, "AG");
        assert_eq!(ags[0].windows[0].used_percent, 16.58);
        assert_eq!(ags[0].windows[1].used_percent, 12.23);
        assert_eq!(ags[0].shared_windows[1].used_percent, 50.0);

        assert_eq!(ags[1].id, "antigravity_2");
        assert_eq!(ags[1].label, "Antigravity 2");
        assert_eq!(ags[1].short_label, "AG2");
        assert_eq!(ags[1].windows[0].used_percent, 0.0);
        assert_eq!(ags[1].windows[1].used_percent, 0.0);

        assert_eq!(ags[2].id, "antigravity_antigravity_375");
        assert_eq!(ags[2].label, "Antigravity-375");
        assert_eq!(ags[2].short_label, "AG-375");
        assert_eq!(ags[2].windows[0].used_percent, 7.3);
        assert_eq!(ags[2].windows[1].used_percent, 80.0);
    }

    #[test]
    fn parses_codex_primary_and_secondary_rate_limits() {
        let now = Utc.with_ymd_and_hms(2026, 12, 4, 10, 0, 0).unwrap();
        let future_5h = (now + Duration::hours(3)).timestamp();
        let future_7d = (now + Duration::days(4)).timestamp();
        let line = format!(
            r#"{{"timestamp":"2026-12-04T09:58:00Z","payload":{{"rate_limits":{{"primary":{{"used_percent":24.0,"window_minutes":300,"resets_at":{future_5h}}},"secondary":{{"used_percent":62.0,"window_minutes":10080,"resets_at":{future_7d}}}}}}}}}"#
        );
        let wins = parse_codex_rate_limit_line(&line, now).unwrap();
        assert_eq!(wins.len(), 2);
        assert_eq!(wins[0].label, "5h");
        assert_eq!(wins[0].used_percent, 24.0);
        assert_eq!(wins[0].window_duration_mins, Some(300));
        assert_eq!(wins[0].checked_at.as_deref(), Some("2026-12-04T09:58:00Z"));
        assert_eq!(wins[1].window_duration_mins, Some(10080));
        assert!(wins[0].is_exact);
        assert_eq!(wins[1].label, "7d");
        assert_eq!(wins[1].used_percent, 62.0);
    }

    #[test]
    fn codex_accepts_one_window_and_ignores_model_specific_limits() {
        let now = Utc.with_ymd_and_hms(2026, 12, 4, 10, 0, 0).unwrap();
        let line = r#"{"payload":{"rate_limits":{"rate_limit_id":"codex","primary":{"used_percent":99.96,"window_minutes":10080},"secondary":null}}}"#;
        let windows = parse_codex_rate_limit_line(line, now).unwrap();
        assert_eq!(windows.len(), 1);
        assert_eq!(windows[0].label, "7d");
        assert_eq!(windows[0].used_percent, 99.96);
        assert!(parse_codex_rate_limit_line(&line.replace("codex", "codex_spark"), now).is_none());
    }

    #[test]
    fn failed_command_execution_mentioning_rate_limit_does_not_exhaust_provider() {
        let now = Utc.with_ymd_and_hms(2026, 12, 6, 9, 10, 0).unwrap();
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch(
            r#"
            CREATE TABLE orchestration_v2_projection_runs (
                run_id TEXT PRIMARY KEY,
                provider TEXT,
                provider_instance_id TEXT,
                status TEXT,
                requested_at TEXT
            );
            CREATE TABLE orchestration_v2_projection_turn_items (
                turn_item_id TEXT PRIMARY KEY,
                run_id TEXT,
                type TEXT,
                status TEXT,
                updated_at TEXT,
                payload_json TEXT
            );
            INSERT INTO orchestration_v2_projection_runs VALUES
                ('run-1', 'antigravity', 'antigravity_2', 'running', '2026-12-06T09:05:00Z');
            INSERT INTO orchestration_v2_projection_turn_items VALUES
                ('cmd-1', 'run-1', 'command_execution', 'failed', '2026-12-06T09:08:00Z',
                 '{"output":"API rate limit exceeded. Resets in 2h30m."}');
            "#,
        )
        .unwrap();

        let mut providers = BTreeMap::new();
        let cached_limits = HashMap::new();
        let mut runs_5h = HashMap::new();
        let mut runs_7d = HashMap::new();
        let mut last_ok_at = HashMap::new();
        let mut active_quota_resets = HashMap::new();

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

        assert!(
            !active_quota_resets.contains_key("antigravity_2"),
            "failed shell command stdout must never trigger provider quota exhaustion"
        );
    }

    #[test]
    fn failed_error_item_triggers_active_quota_reset_via_indexed_query() {
        let now = Utc.with_ymd_and_hms(2026, 12, 6, 9, 10, 0).unwrap();
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch(
            r#"
            CREATE TABLE orchestration_v2_projection_runs (
                run_id TEXT PRIMARY KEY,
                provider TEXT,
                provider_instance_id TEXT,
                status TEXT,
                requested_at TEXT
            );
            CREATE TABLE orchestration_v2_projection_turn_items (
                turn_item_id TEXT PRIMARY KEY,
                run_id TEXT,
                type TEXT,
                status TEXT,
                updated_at TEXT,
                payload_json TEXT
            );
            CREATE INDEX idx_failed_err ON orchestration_v2_projection_turn_items(updated_at DESC)
                WHERE type = 'error' AND status = 'failed';
            INSERT INTO orchestration_v2_projection_runs VALUES
                ('run-1', 'antigravity', 'antigravity_2', 'failed', '2026-12-06T09:05:00Z');
            INSERT INTO orchestration_v2_projection_turn_items VALUES
                ('err-1', 'run-1', 'error', 'failed', '2026-12-06T09:08:00Z',
                 '{"message":"Individual quota reached. Resets in 2h30m."}');
            "#,
        )
        .unwrap();

        let mut providers = BTreeMap::new();
        let cached_limits = HashMap::new();
        let mut runs_5h = HashMap::new();
        let mut runs_7d = HashMap::new();
        let mut last_ok_at = HashMap::new();
        let mut active_quota_resets = HashMap::new();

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

        let reset = active_quota_resets
            .get("antigravity_2")
            .expect("failed error quota item must be detected");
        assert!(reset.resets_at > now);
    }

    #[test]
    fn codex_tail_scanner_finds_rate_limits_in_large_file() {
        let tmp = std::env::temp_dir().join(format!(
            "t3-peek-codex-tail-test-{}.jsonl",
            std::process::id()
        ));
        let now = Utc.with_ymd_and_hms(2026, 12, 4, 10, 0, 0).unwrap();
        let future_5h = (now + Duration::hours(3)).timestamp();

        let mut content = String::with_capacity(400 * 1024);
        let pad_line = "{\"type\":\"noop\",\"padding\":\"xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx\"}\n";
        while content.len() < 350 * 1024 {
            content.push_str(pad_line);
        }
        content.push_str(&format!(
            "{{\"payload\":{{\"rate_limits\":{{\"primary\":{{\"used_percent\":42.0,\"window_minutes\":300,\"resets_at\":{future_5h}}}}}}}}}\n"
        ));
        fs::write(&tmp, &content).unwrap();
        let len = fs::metadata(&tmp).unwrap().len();

        let (_, windows) = find_latest_codex_rate_limit_in_file(&tmp, len, now)
            .expect("tail scan should locate rate_limits near EOF");
        let _ = fs::remove_file(&tmp);

        assert_eq!(windows.len(), 1);
        assert_eq!(windows[0].label, "5h");
        assert_eq!(windows[0].used_percent, 42.0);
    }

    #[test]
    fn generates_distinct_short_labels() {
        // Generic defaults keep crisp 2-letter codes
        assert_eq!(
            make_short_label("antigravity", "Antigravity", "antigravity"),
            "AG"
        );
        assert_eq!(
            make_short_label("antigravity_2", "Antigravity", "antigravity"),
            "AG2"
        );
        assert_eq!(
            make_short_label("antigravity_2", "Antigravity 2", "antigravity"),
            "AG2"
        );
        assert_eq!(
            make_short_label("claudeAgent", "Claude", "claudeAgent"),
            "CL"
        );
        assert_eq!(
            make_short_label("claudeAgent_2", "Claude", "claudeAgent"),
            "CL2"
        );
        assert_eq!(make_short_label("codex", "Codex", "codex"), "CX");

        // Verbose driver-prefixed labels shorten the driver word cleanly
        assert_eq!(
            make_short_label(
                "antigravity_antigravity_375",
                "Antigravity-375",
                "antigravity"
            ),
            "AG-375"
        );
        assert_eq!(
            make_short_label("antigravity_work", "Antigravity Work", "antigravity"),
            "AG-Work"
        );
        assert_eq!(
            make_short_label("claudeAgent_work", "Claude Personal", "claudeAgent"),
            "CL-Personal"
        );

        // Custom user-assigned display names appear verbatim on the HUD pill
        assert_eq!(
            make_short_label("antigravity", "AG-mm", "antigravity"),
            "AG-mm"
        );
        assert_eq!(
            make_short_label("antigravity_2", "AG-mm-2", "antigravity"),
            "AG-mm-2"
        );
        assert_eq!(
            make_short_label("antigravity_antigravity_375", "AG-375", "antigravity"),
            "AG-375"
        );
        assert_eq!(
            make_short_label("antigravity_antigravity_saim0", "AG-saim0", "antigravity"),
            "AG-saim0"
        );

        // Overlong custom display names truncate cleanly without trailing separators
        assert_eq!(
            make_short_label(
                "antigravity_custom",
                "My-Super-Long-Provider",
                "antigravity"
            ),
            "My-Super-Lon"
        );
    }

    #[test]
    fn disambiguates_duplicate_short_labels_without_collisions() {
        let mut items = vec![
            ProviderLimitSummary {
                id: "antigravity".to_string(),
                driver: "antigravity".to_string(),
                label: "Antigravity".to_string(),
                short_label: "AG".to_string(),
                accent_color: "#38bdf8".to_string(),
                quota_reached: false,
                rate_limit_resets_at: None,
                windows: Vec::new(),
                shared_windows: Vec::new(),
            },
            ProviderLimitSummary {
                id: "antigravity_2".to_string(),
                driver: "antigravity".to_string(),
                label: "Antigravity 2".to_string(),
                short_label: "AG2".to_string(),
                accent_color: "#9a25eb".to_string(),
                quota_reached: false,
                rate_limit_resets_at: None,
                windows: Vec::new(),
                shared_windows: Vec::new(),
            },
            ProviderLimitSummary {
                id: "antigravity_extra".to_string(),
                driver: "antigravity".to_string(),
                label: "Antigravity".to_string(),
                short_label: "AG".to_string(),
                accent_color: "#ff0000".to_string(),
                quota_reached: false,
                rate_limit_resets_at: None,
                windows: Vec::new(),
                shared_windows: Vec::new(),
            },
        ];

        disambiguate_labels(&mut items);
        assert_eq!(items[0].short_label, "AG");
        assert_eq!(items[1].short_label, "AG2");
        assert_eq!(items[2].short_label, "AG3");
    }
}

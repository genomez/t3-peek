use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MonitorSnapshot {
    pub generated_at: String,
    pub server_online: bool,
    pub server_version: Option<String>,
    pub server_started_at: Option<String>,
    pub data_dir: String,
    pub working_count: usize,
    pub attention_count: usize,
    pub subagent_active_count: usize,
    pub workflow_active_count: usize,
    pub completed_today_count: usize,
    pub failed_recent_count: usize,
    pub threads: Vec<ThreadSummary>,
    pub environments: Vec<EnvironmentSummary>,
    #[serde(default)]
    pub provider_limits: Vec<ProviderLimitSummary>,
    pub activity_series: Vec<u32>,
    pub events_per_minute: u32,
}

impl Default for MonitorSnapshot {
    fn default() -> Self {
        Self {
            generated_at: chrono::Utc::now().to_rfc3339(),
            server_online: false,
            server_version: None,
            server_started_at: None,
            data_dir: String::new(),
            working_count: 0,
            attention_count: 0,
            subagent_active_count: 0,
            workflow_active_count: 0,
            completed_today_count: 0,
            failed_recent_count: 0,
            threads: Vec::new(),
            environments: Vec::new(),
            provider_limits: Vec::new(),
            activity_series: vec![0; 30],
            events_per_minute: 0,
        }
    }
}

impl MonitorSnapshot {
    /// Returns true if two snapshots represent the same user-visible telemetry state,
    /// ignoring wall-clock timestamps (`generated_at` and the local environment's `last_updated_at`).
    pub fn same_content(&self, other: &Self) -> bool {
        if self.server_online != other.server_online
            || self.server_version != other.server_version
            || self.server_started_at != other.server_started_at
            || self.data_dir != other.data_dir
            || self.working_count != other.working_count
            || self.attention_count != other.attention_count
            || self.subagent_active_count != other.subagent_active_count
            || self.workflow_active_count != other.workflow_active_count
            || self.completed_today_count != other.completed_today_count
            || self.failed_recent_count != other.failed_recent_count
            || self.events_per_minute != other.events_per_minute
            || self.activity_series != other.activity_series
            || self.threads != other.threads
            || self.provider_limits != other.provider_limits
            || self.environments.len() != other.environments.len()
        {
            return false;
        }
        self.environments
            .iter()
            .zip(other.environments.iter())
            .all(|(a, b)| {
                a.id == b.id
                    && a.label == b.label
                    && a.kind == b.kind
                    && a.status == b.status
                    && a.url == b.url
                    && a.ssh_host == b.ssh_host
                    && a.working_count == b.working_count
                    && a.attention_count == b.attention_count
                    && a.last_error == b.last_error
                    && (a.kind == "local" || a.last_updated_at == b.last_updated_at)
            })
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProviderLimitWindow {
    pub id: String,
    pub label: String,
    pub used_percent: f64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub window_duration_mins: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub checked_at: Option<String>,
    pub resets_at: Option<String>,
    pub is_exact: bool,
    pub detail: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub pool: Option<String>,
    #[serde(default)]
    pub is_shared: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProviderLimitSummary {
    pub id: String,
    pub driver: String,
    pub label: String,
    pub short_label: String,
    pub accent_color: String,
    pub quota_reached: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub rate_limit_resets_at: Option<String>,
    pub windows: Vec<ProviderLimitWindow>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub shared_windows: Vec<ProviderLimitWindow>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ThreadSummary {
    pub thread_id: String,
    pub project_id: Option<String>,
    pub project_title: String,
    pub workspace_root: Option<String>,
    pub title: String,
    pub status: String,
    pub environment_id: String,
    pub environment_label: String,
    pub is_remote: bool,
    pub provider: Option<String>,
    pub model: Option<String>,
    pub branch: Option<String>,
    pub active_run_id: Option<String>,
    pub started_at: Option<String>,
    pub updated_at: String,
    pub pending_request_count: usize,
    pub pending_request_kind: Option<String>,
    pub active_subagents: usize,
    pub is_subagent_thread: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EnvironmentSummary {
    pub id: String,
    pub label: String,
    pub kind: String,
    pub status: String,
    pub url: Option<String>,
    pub ssh_host: Option<String>,
    pub working_count: usize,
    pub attention_count: usize,
    pub last_updated_at: Option<String>,
    pub last_error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum PlacementMode {
    Floating,
    Taskbar,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum Orientation {
    Horizontal,
    Vertical,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum ScreenAnchor {
    TopLeft,
    TopCenter,
    TopRight,
    MiddleLeft,
    MiddleRight,
    BottomLeft,
    BottomCenter,
    BottomRight,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct FloatingOffset {
    pub monitor_name: String,
    pub anchor: ScreenAnchor,
    pub x: f64,
    pub y: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum TaskbarSide {
    LeftOfTray,
    LeftEdge,
    CenterRight,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum ThemeMode {
    Dark,
    Light,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum GaugeStyle {
    Ring,
    Bar,
    Minimal,
}

#[derive(Debug, Clone, Copy, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum ProviderQuotaMode {
    #[default]
    Usage,
    Remaining,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum HudPreset {
    Essential,
    Standard,
    Custom,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum PillFont {
    Instrument,
    DmSans,
    Jakarta,
    Inter,
    SfPro,
}

fn default_gauge_style() -> GaugeStyle {
    GaugeStyle::Ring
}

fn default_hud_preset() -> HudPreset {
    HudPreset::Standard
}

fn default_pill_font() -> PillFont {
    PillFont::Instrument
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TaskbarMetrics {
    pub available_width: u32,
    pub taskbar_height: u32,
    pub detected: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct RemoteVmConfig {
    pub id: String,
    pub label: String,
    pub ssh_target: String,
    #[serde(default = "default_ssh_port")]
    pub ssh_port: u16,
    #[serde(default)]
    pub ssh_key_path: Option<String>,
    #[serde(default = "default_remote_t3_dir")]
    pub remote_t3_data_dir: String,
    #[serde(default = "default_true")]
    pub enabled: bool,
    #[serde(default = "default_remote_poll_sec")]
    pub poll_interval_sec: u64,
}

fn default_ssh_port() -> u16 {
    22
}

fn default_remote_t3_dir() -> String {
    "~/.t3/userdata".to_string()
}

fn default_true() -> bool {
    true
}

fn default_remote_poll_sec() -> u64 {
    5
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct MonitorSettings {
    pub overlay_visible: bool,
    pub click_through_locked: bool,
    pub placement_mode: PlacementMode,
    pub orientation: Orientation,
    pub anchor: ScreenAnchor,
    #[serde(default)]
    pub floating_offset: Option<FloatingOffset>,
    pub taskbar_side: TaskbarSide,
    pub taskbar_offset_x: i32,
    pub monitor_index: usize,
    pub theme_mode: ThemeMode,
    #[serde(default = "default_gauge_style")]
    pub gauge_style: GaugeStyle,
    #[serde(default = "default_hud_preset")]
    pub hud_preset: HudPreset,
    #[serde(default = "default_pill_font")]
    pub pill_font: PillFont,
    pub pill_opacity: f64,
    pub backdrop_blur: bool,
    #[serde(default = "default_true")]
    pub pill_shadow: bool,
    #[serde(default = "default_true")]
    pub taskbar_auto_fit: bool,
    #[serde(default)]
    pub taskbar_keep_visible_when_idle: bool,
    #[serde(default)]
    pub scroll_thread_title: bool,
    #[serde(default = "default_true")]
    pub stable_ticker_width: bool,
    #[serde(default = "default_true")]
    pub auto_check_updates: bool,
    pub label_font_size: u32,
    pub value_font_size: u32,
    pub show_working_pill: bool,
    #[serde(default)]
    pub show_attention_pill: bool,
    #[serde(default)]
    pub show_subagents_pill: bool,
    pub show_ticker_pill: bool,
    pub show_sparkline_pill: bool,
    pub show_remote_badge: bool,
    #[serde(default = "default_true")]
    pub show_provider_limits: bool,
    #[serde(default)]
    pub provider_quota_mode: ProviderQuotaMode,
    #[serde(default)]
    pub show_dock_quota_label: bool,
    #[serde(default = "default_true")]
    pub show_quota_pace: bool,
    pub polling_interval_ms: u64,
    pub t3_data_dir_override: Option<String>,
    pub include_linked_environments: bool,
    #[serde(default)]
    pub discover_linked_peers_over_ssh: bool,
    pub remote_vms: Vec<RemoteVmConfig>,
    pub alert_on_complete: bool,
    pub alert_on_failure: bool,
    pub alert_on_attention: bool,
    pub enable_sound_cues: bool,
    pub sound_volume: f64,
    pub enable_os_notifications: bool,
    pub toggle_overlay_shortcut: String,
    pub toggle_lock_shortcut: String,
}

impl Default for MonitorSettings {
    fn default() -> Self {
        Self {
            overlay_visible: true,
            click_through_locked: false,
            placement_mode: PlacementMode::Floating,
            orientation: Orientation::Horizontal,
            anchor: ScreenAnchor::TopCenter,
            floating_offset: None,
            taskbar_side: TaskbarSide::LeftOfTray,
            taskbar_offset_x: 12,
            monitor_index: 0,
            theme_mode: ThemeMode::Dark,
            gauge_style: GaugeStyle::Ring,
            hud_preset: HudPreset::Standard,
            pill_font: PillFont::Instrument,
            pill_opacity: 0.42,
            backdrop_blur: true,
            pill_shadow: true,
            taskbar_auto_fit: true,
            taskbar_keep_visible_when_idle: false,
            scroll_thread_title: false,
            stable_ticker_width: true,
            auto_check_updates: true,
            label_font_size: 11,
            value_font_size: 13,
            show_working_pill: true,
            show_attention_pill: false,
            show_subagents_pill: false,
            show_ticker_pill: true,
            show_sparkline_pill: true,
            show_remote_badge: true,
            show_provider_limits: true,
            provider_quota_mode: ProviderQuotaMode::default(),
            show_dock_quota_label: false,
            show_quota_pace: true,
            polling_interval_ms: 1000,
            t3_data_dir_override: None,
            include_linked_environments: true,
            discover_linked_peers_over_ssh: false,
            remote_vms: Vec::new(),
            alert_on_complete: true,
            alert_on_failure: true,
            alert_on_attention: true,
            enable_sound_cues: true,
            sound_volume: 0.45,
            enable_os_notifications: true,
            toggle_overlay_shortcut: "CommandOrControl+Shift+M".to_string(),
            toggle_lock_shortcut: "CommandOrControl+Shift+L".to_string(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AlertEvent {
    pub id: String,
    pub kind: String,
    pub thread_id: String,
    pub title: String,
    pub project_title: String,
    pub environment_label: String,
    pub timestamp: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DisplayMonitorInfo {
    pub index: usize,
    pub name: String,
    pub width: u32,
    pub height: u32,
    pub x: i32,
    pub y: i32,
    pub scale_factor: f64,
    pub is_primary: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RemoteTestResult {
    pub ok: bool,
    pub message: String,
    pub working_count: usize,
    pub thread_count: usize,
    pub latency_ms: u64,
}

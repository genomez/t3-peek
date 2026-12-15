use crate::types::MonitorSettings;
use std::fs;
use std::path::PathBuf;
use std::sync::RwLock;

pub struct SettingsManager {
    path: PathBuf,
    state: RwLock<MonitorSettings>,
}

impl SettingsManager {
    pub fn new(config_dir: PathBuf) -> Self {
        let path = config_dir.join("settings.json");
        let loaded = load_from_disk(&path).unwrap_or_default();
        Self {
            path,
            state: RwLock::new(loaded),
        }
    }

    pub fn get(&self) -> MonitorSettings {
        self.state
            .read()
            .map(|guard| guard.clone())
            .unwrap_or_default()
    }

    pub fn peer_ssh_discovery_enabled(&self) -> bool {
        self.state.read().is_ok_and(|settings| {
            settings.include_linked_environments && settings.discover_linked_peers_over_ssh
        })
    }

    pub fn save(&self, mut next: MonitorSettings) -> Result<MonitorSettings, String> {
        next.pill_opacity = next.pill_opacity.clamp(0.15, 0.95);
        next.label_font_size = next.label_font_size.clamp(9, 18);
        next.value_font_size = next.value_font_size.clamp(11, 24);
        next.polling_interval_ms = next.polling_interval_ms.clamp(400, 10_000);
        next.sound_volume = next.sound_volume.clamp(0.0, 1.0);

        if let Some(parent) = self.path.parent() {
            fs::create_dir_all(parent)
                .map_err(|e| format!("Failed to create settings directory: {e}"))?;
        }
        let json = serde_json::to_string_pretty(&next)
            .map_err(|e| format!("Failed to serialize settings: {e}"))?;
        let tmp = self.path.with_extension("json.tmp");
        fs::write(&tmp, json).map_err(|e| format!("Failed to write temp settings: {e}"))?;
        fs::rename(&tmp, &self.path).map_err(|e| format!("Failed to commit settings: {e}"))?;

        if let Ok(mut guard) = self.state.write() {
            *guard = next.clone();
        }
        Ok(next)
    }

    pub fn reset(&self) -> Result<MonitorSettings, String> {
        self.save(MonitorSettings::default())
    }
}

fn load_from_disk(path: &PathBuf) -> Option<MonitorSettings> {
    let raw = fs::read_to_string(path).ok()?;
    serde_json::from_str::<MonitorSettings>(&raw).ok()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn quota_pace_defaults_on_and_can_be_disabled() {
        let mut saved = serde_json::to_value(MonitorSettings::default()).unwrap();
        assert_eq!(saved["showQuotaPace"], true);
        saved.as_object_mut().unwrap().remove("showQuotaPace");
        let mut legacy: MonitorSettings = serde_json::from_value(saved).unwrap();
        assert!(legacy.show_quota_pace);
        legacy.show_quota_pace = false;
        assert_eq!(serde_json::to_value(legacy).unwrap()["showQuotaPace"], false);
    }

    #[test]
    fn dock_quota_label_defaults_off_and_can_be_saved() {
        let mut saved = serde_json::to_value(MonitorSettings::default()).unwrap();
        assert_eq!(saved["showDockQuotaLabel"], false);
        saved.as_object_mut().unwrap().remove("showDockQuotaLabel");
        let legacy: MonitorSettings = serde_json::from_value(saved.clone()).unwrap();
        assert!(!legacy.show_dock_quota_label);
        saved["showDockQuotaLabel"] = serde_json::json!(true);
        let enabled: MonitorSettings = serde_json::from_value(saved.clone()).unwrap();
        assert!(enabled.show_dock_quota_label);
        assert_eq!(serde_json::to_value(enabled).unwrap(), saved);
    }

    #[test]
    fn stable_ticker_width_defaults_on_and_can_be_disabled() {
        let mut saved = serde_json::to_value(MonitorSettings::default()).unwrap();
        assert_eq!(saved["stableTickerWidth"], true);
        saved.as_object_mut().unwrap().remove("stableTickerWidth");
        let mut legacy: MonitorSettings = serde_json::from_value(saved).unwrap();
        assert!(legacy.stable_ticker_width);
        legacy.stable_ticker_width = false;
        let saved = serde_json::to_value(legacy).unwrap();
        assert!(!serde_json::from_value::<MonitorSettings>(saved).unwrap().stable_ticker_width);
    }

    #[test]
    fn idle_dock_is_opt_in_and_survives_a_settings_round_trip() {
        let defaults = MonitorSettings::default();
        assert!(!defaults.taskbar_keep_visible_when_idle);
        let mut saved = serde_json::to_value(&defaults).unwrap();
        saved.as_object_mut().unwrap().remove("taskbarKeepVisibleWhenIdle");
        let legacy: MonitorSettings = serde_json::from_value(saved.clone()).unwrap();
        assert_eq!(legacy, defaults);

        saved["taskbarKeepVisibleWhenIdle"] = serde_json::json!(true);
        let enabled: MonitorSettings = serde_json::from_value(saved.clone()).unwrap();
        assert!(enabled.taskbar_keep_visible_when_idle);
        assert_eq!(serde_json::to_value(enabled).unwrap(), saved);
    }

    #[test]
    fn peer_ssh_discovery_is_off_for_default_and_existing_settings() {
        let defaults = MonitorSettings::default();
        assert!(!defaults.discover_linked_peers_over_ssh);

        let mut legacy = serde_json::to_value(&defaults).unwrap();
        legacy
            .as_object_mut()
            .unwrap()
            .remove("discoverLinkedPeersOverSsh");
        let loaded: MonitorSettings = serde_json::from_value(legacy).unwrap();
        assert_eq!(loaded, defaults);
    }

    #[test]
    fn peer_ssh_discovery_requires_both_settings_and_preserves_opt_in() {
        let settings = SettingsManager {
            path: PathBuf::new(),
            state: RwLock::new(MonitorSettings::default()),
        };
        assert!(!settings.peer_ssh_discovery_enabled());

        let opted_in = MonitorSettings {
            discover_linked_peers_over_ssh: true,
            ..settings.get()
        };
        let saved = serde_json::to_value(&opted_in).unwrap();
        assert_eq!(saved["discoverLinkedPeersOverSsh"], true);
        *settings.state.write().unwrap() = serde_json::from_value(saved).unwrap();
        assert!(settings.peer_ssh_discovery_enabled());

        settings.state.write().unwrap().include_linked_environments = false;
        assert!(!settings.peer_ssh_discovery_enabled());
    }
}

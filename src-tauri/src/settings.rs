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

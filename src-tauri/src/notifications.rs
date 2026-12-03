use crate::types::{AlertEvent, MonitorSettings, MonitorSnapshot};
use chrono::Utc;
use std::collections::HashMap;

#[derive(Debug, Clone)]
struct PrevThreadState {
    status: String,
    pending_request_count: usize,
    active_run_id: Option<String>,
}

#[derive(Default)]
pub struct AlertTracker {
    initialized: bool,
    previous: HashMap<String, PrevThreadState>,
    seq: u64,
}

impl AlertTracker {
    pub fn diff(
        &mut self,
        snapshot: &MonitorSnapshot,
        settings: &MonitorSettings,
    ) -> Vec<AlertEvent> {
        let mut alerts = Vec::new();
        let mut next_map = HashMap::with_capacity(snapshot.threads.len());

        for t in &snapshot.threads {
            let key = format!("{}:{}", t.environment_id, t.thread_id);
            let next_state = PrevThreadState {
                status: t.status.clone(),
                pending_request_count: t.pending_request_count,
                active_run_id: t.active_run_id.clone(),
            };

            if self.initialized && !t.is_subagent_thread {
                if let Some(prev) = self.previous.get(&key) {
                    let was_active = matches!(prev.status.as_str(), "running" | "waiting");
                    let same_or_newer_run = prev.active_run_id == t.active_run_id
                        || t.active_run_id.is_some();

                    if settings.alert_on_attention
                        && t.pending_request_count > prev.pending_request_count
                    {
                        self.seq += 1;
                        alerts.push(AlertEvent {
                            id: format!("alert-{}", self.seq),
                            kind: "attention".to_string(),
                            thread_id: t.thread_id.clone(),
                            title: t.title.clone(),
                            project_title: t.project_title.clone(),
                            environment_label: t.environment_label.clone(),
                            timestamp: Utc::now().to_rfc3339(),
                        });
                    } else if settings.alert_on_failure
                        && was_active
                        && same_or_newer_run
                        && t.status == "failed"
                    {
                        self.seq += 1;
                        alerts.push(AlertEvent {
                            id: format!("alert-{}", self.seq),
                            kind: "failed".to_string(),
                            thread_id: t.thread_id.clone(),
                            title: t.title.clone(),
                            project_title: t.project_title.clone(),
                            environment_label: t.environment_label.clone(),
                            timestamp: Utc::now().to_rfc3339(),
                        });
                    } else if settings.alert_on_complete
                        && was_active
                        && same_or_newer_run
                        && t.status == "completed"
                    {
                        self.seq += 1;
                        alerts.push(AlertEvent {
                            id: format!("alert-{}", self.seq),
                            kind: "completed".to_string(),
                            thread_id: t.thread_id.clone(),
                            title: t.title.clone(),
                            project_title: t.project_title.clone(),
                            environment_label: t.environment_label.clone(),
                            timestamp: Utc::now().to_rfc3339(),
                        });
                    }
                } else if settings.alert_on_attention && t.pending_request_count > 0 {
                    self.seq += 1;
                    alerts.push(AlertEvent {
                        id: format!("alert-{}", self.seq),
                        kind: "attention".to_string(),
                        thread_id: t.thread_id.clone(),
                        title: t.title.clone(),
                        project_title: t.project_title.clone(),
                        environment_label: t.environment_label.clone(),
                        timestamp: Utc::now().to_rfc3339(),
                    });
                }
            }

            next_map.insert(key, next_state);
        }

        self.previous = next_map;
        self.initialized = true;
        alerts
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::types::ThreadSummary;

    fn make_thread(status: &str, pending: usize) -> ThreadSummary {
        ThreadSummary {
            thread_id: "t1".into(),
            project_id: Some("p1".into()),
            project_title: "t3-monitor".into(),
            workspace_root: None,
            title: "Build HUD".into(),
            status: status.into(),
            environment_id: "local".into(),
            environment_label: "Local".into(),
            is_remote: false,
            provider: Some("antigravity".into()),
            model: Some("gemini-4-neon".into()),
            branch: Some("master".into()),
            active_run_id: Some("run1".into()),
            started_at: None,
            updated_at: Utc::now().to_rfc3339(),
            pending_request_count: pending,
            pending_request_kind: if pending > 0 { Some("approval".into()) } else { None },
            active_subagents: 0,
            is_subagent_thread: false,
        }
    }

    #[test]
    fn emits_alerts_only_after_baseline() {
        let mut tracker = AlertTracker::default();
        let settings = MonitorSettings::default();

        let mut snap = MonitorSnapshot::default();
        snap.threads = vec![make_thread("running", 0)];
        assert!(tracker.diff(&snap, &settings).is_empty());

        snap.threads = vec![make_thread("waiting", 1)];
        let alerts = tracker.diff(&snap, &settings);
        assert_eq!(alerts.len(), 1);
        assert_eq!(alerts[0].kind, "attention");

        snap.threads = vec![make_thread("completed", 0)];
        let alerts = tracker.diff(&snap, &settings);
        assert_eq!(alerts.len(), 1);
        assert_eq!(alerts[0].kind, "completed");
    }
}

import { create } from "zustand";
import { playAlertCue } from "@/lib/sound";
import {
  createPreviewSnapshot,
  fetchMonitors,
  fetchSettings,
  fetchSnapshot,
  fetchTaskbarMetrics,
  getAppVersionIpc,
  getPlatformIpc,
  listenAlerts,
  listenSettings,
  listenSnapshot,
  resetSettingsIpc,
  saveSettingsIpc,
} from "@/lib/tauri";
import {
  DEFAULT_SETTINGS,
  type AlertEvent,
  type DisplayMonitorInfo,
  type HudPreset,
  type MonitorSettings,
  type MonitorSnapshot,
  type TaskbarMetrics,
} from "@/lib/types";

interface MonitorStoreState {
  snapshot: MonitorSnapshot;
  settings: MonitorSettings;
  monitors: DisplayMonitorInfo[];
  taskbarMetrics: TaskbarMetrics;
  recentAlert: AlertEvent | null;
  appVersion: string;
  platform: string;
  hydrated: boolean;
  init: (options?: { playSounds?: boolean }) => Promise<() => void>;
  updateSettings: (patch: Partial<MonitorSettings>) => Promise<void>;
  applyPreset: (preset: Exclude<HudPreset, "custom">) => Promise<void>;
  replaceSettings: (next: MonitorSettings) => Promise<void>;
  resetSettings: () => Promise<void>;
  refreshMonitors: () => Promise<void>;
  refreshTaskbarMetrics: () => Promise<void>;
  clearRecentAlert: () => void;
}

let alertTimer: ReturnType<typeof setTimeout> | null = null;

export const useMonitorStore = create<MonitorStoreState>((set, get) => ({
  snapshot: createPreviewSnapshot(),
  settings: DEFAULT_SETTINGS,
  monitors: [],
  taskbarMetrics: { availableWidth: 320, taskbarHeight: 44, detected: false },
  recentAlert: null,
  appVersion: "0.1.5",
  platform: "windows",
  hydrated: false,

  init: async (options) => {
    const [snapshot, settings, monitors, taskbarMetrics, appVersion, platform] = await Promise.all([
      fetchSnapshot(),
      fetchSettings(),
      fetchMonitors(),
      fetchTaskbarMetrics(),
      getAppVersionIpc(),
      getPlatformIpc(),
    ]);

    set({
      snapshot,
      settings,
      monitors,
      taskbarMetrics,
      appVersion,
      platform,
      hydrated: true,
    });

    const unlistenSnap = await listenSnapshot((nextSnap) => {
      set({ snapshot: nextSnap });
    });

    const unlistenSettings = await listenSettings((nextSettings) => {
      set({ settings: nextSettings });
      if (nextSettings.placementMode === "taskbar") {
        void fetchTaskbarMetrics().then((tm) => set({ taskbarMetrics: tm }));
      }
    });

    const unlistenAlerts = await listenAlerts((alert) => {
      set({ recentAlert: alert });
      if (alertTimer) clearTimeout(alertTimer);
      alertTimer = setTimeout(() => {
        set({ recentAlert: null });
      }, 4500);

      const currentSettings = get().settings;
      if (options?.playSounds && currentSettings.enableSoundCues) {
        const cueKind =
          alert.kind === "attention"
            ? "attention"
            : alert.kind === "failed"
              ? "failed"
              : "completed";
        playAlertCue(cueKind, currentSettings.soundVolume);
      }
    });

    return () => {
      unlistenSnap();
      unlistenSettings();
      unlistenAlerts();
      if (alertTimer) clearTimeout(alertTimer);
    };
  },

  updateSettings: async (patch) => {
    const resetFloatingOffset = patch.anchor !== undefined || patch.monitorIndex !== undefined;
    const merged: MonitorSettings = { ...get().settings, ...patch };
    if (resetFloatingOffset) merged.floatingOffset = null;
    set({ settings: merged });
    const saved = await saveSettingsIpc(merged, resetFloatingOffset);
    set({ settings: saved });
    if (
      patch.placementMode !== undefined ||
      patch.taskbarSide !== undefined ||
      patch.taskbarOffsetX !== undefined ||
      patch.monitorIndex !== undefined
    ) {
      const tm = await fetchTaskbarMetrics();
      set({ taskbarMetrics: tm });
    }
  },

  applyPreset: async (preset) => {
    const patch: Partial<MonitorSettings> =
      preset === "essential"
        ? {
            hudPreset: "essential",
            labelFontSize: 10,
            valueFontSize: 12,
            showWorkingPill: true,
            showAttentionPill: false,
            showSubagentsPill: false,
            showTickerPill: true,
            showSparklinePill: false,
            showRemoteBadge: true,
            showProviderLimits: false,
          }
        : {
            hudPreset: "standard",
            labelFontSize: 11,
            valueFontSize: 13,
            showWorkingPill: true,
            showAttentionPill: false,
            showSubagentsPill: false,
            showTickerPill: true,
            showSparklinePill: true,
            showRemoteBadge: true,
            showProviderLimits: true,
          };
    await get().updateSettings(patch);
  },

  replaceSettings: async (next) => {
    set({ settings: next });
    const saved = await saveSettingsIpc(next);
    set({ settings: saved });
  },

  resetSettings: async () => {
    const saved = await resetSettingsIpc();
    set({ settings: saved });
  },

  refreshMonitors: async () => {
    const monitors = await fetchMonitors();
    set({ monitors });
  },

  refreshTaskbarMetrics: async () => {
    const taskbarMetrics = await fetchTaskbarMetrics();
    set({ taskbarMetrics });
  },

  clearRecentAlert: () => set({ recentAlert: null }),
}));

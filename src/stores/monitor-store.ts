import { create } from "zustand";
import { playAlertCue } from "@/lib/sound";
import {
  createPreviewSnapshot,
  fetchMonitors,
  fetchSettings,
  fetchSnapshot,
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
  type MonitorSettings,
  type MonitorSnapshot,
} from "@/lib/types";

interface MonitorStoreState {
  snapshot: MonitorSnapshot;
  settings: MonitorSettings;
  monitors: DisplayMonitorInfo[];
  recentAlert: AlertEvent | null;
  appVersion: string;
  platform: string;
  hydrated: boolean;
  init: (options?: { playSounds?: boolean }) => Promise<() => void>;
  updateSettings: (patch: Partial<MonitorSettings>) => Promise<void>;
  replaceSettings: (next: MonitorSettings) => Promise<void>;
  resetSettings: () => Promise<void>;
  refreshMonitors: () => Promise<void>;
  clearRecentAlert: () => void;
}

let alertTimer: ReturnType<typeof setTimeout> | null = null;

export const useMonitorStore = create<MonitorStoreState>((set, get) => ({
  snapshot: createPreviewSnapshot(),
  settings: DEFAULT_SETTINGS,
  monitors: [],
  recentAlert: null,
  appVersion: "0.1.0",
  platform: "windows",
  hydrated: false,

  init: async (options) => {
    const [snapshot, settings, monitors, appVersion, platform] = await Promise.all([
      fetchSnapshot(),
      fetchSettings(),
      fetchMonitors(),
      getAppVersionIpc(),
      getPlatformIpc(),
    ]);

    set({
      snapshot,
      settings,
      monitors,
      appVersion,
      platform,
      hydrated: true,
    });

    const unlistenSnap = await listenSnapshot((nextSnap) => {
      set({ snapshot: nextSnap });
    });

    const unlistenSettings = await listenSettings((nextSettings) => {
      set({ settings: nextSettings });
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
    const merged: MonitorSettings = { ...get().settings, ...patch };
    set({ settings: merged });
    const saved = await saveSettingsIpc(merged);
    set({ settings: saved });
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

  clearRecentAlert: () => set({ recentAlert: null }),
}));

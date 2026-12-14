import { create } from "zustand";
import { emit, listen } from "@tauri-apps/api/event";
import { check, type Update } from "@tauri-apps/plugin-updater";
import { relaunch } from "@tauri-apps/plugin-process";
import { playAlertCue } from "@/lib/sound";
import {
  createPreviewSnapshot,
  fetchMonitors,
  fetchSettings,
  fetchSnapshot,
  fetchTaskbarMetrics,
  getAppVersionIpc,
  getPlatformIpc,
  isTauriRuntime,
  listenAlerts,
  listenSettings,
  listenSnapshot,
  openSettingsWindowIpc,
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

export interface AvailableUpdateInfo {
  version: string;
  body?: string;
  date?: string;
}

export type UpdateStatus =
  | "idle"
  | "checking"
  | "available"
  | "downloading"
  | "installing"
  | "up-to-date"
  | "error";

interface MonitorStoreState {
  snapshot: MonitorSnapshot;
  settings: MonitorSettings;
  monitors: DisplayMonitorInfo[];
  taskbarMetrics: TaskbarMetrics;
  recentAlert: AlertEvent | null;
  appVersion: string;
  platform: string;
  hydrated: boolean;
  availableUpdate: AvailableUpdateInfo | null;
  updateStatus: UpdateStatus;
  updateProgress: number | null;
  updateMessage: string | null;
  init: (options?: { playSounds?: boolean; checkUpdates?: boolean }) => Promise<() => void>;
  updateSettings: (patch: Partial<MonitorSettings>) => Promise<void>;
  applyPreset: (preset: Exclude<HudPreset, "custom">) => Promise<void>;
  replaceSettings: (next: MonitorSettings) => Promise<void>;
  resetSettings: () => Promise<void>;
  refreshMonitors: () => Promise<void>;
  refreshTaskbarMetrics: () => Promise<void>;
  checkForUpdates: (options?: { silent?: boolean }) => Promise<void>;
  installAvailableUpdate: () => Promise<void>;
  dismissUpdateBanner: () => void;
  clearRecentAlert: () => void;
}

let alertTimer: ReturnType<typeof setTimeout> | null = null;
let pendingUpdateHandle: Update | null = null;

export const useMonitorStore = create<MonitorStoreState>((set, get) => ({
  snapshot: createPreviewSnapshot(),
  settings: DEFAULT_SETTINGS,
  monitors: [],
  taskbarMetrics: { availableWidth: 320, taskbarHeight: 44, detected: false },
  recentAlert: null,
  appVersion: "0.1.5",
  platform: "windows",
  hydrated: false,
  availableUpdate: null,
  updateStatus: "idle",
  updateProgress: null,
  updateMessage: null,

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

    // Keep availableUpdate in sync across both Settings and Overlay HUD windows
    const unlistenUpdate = isTauriRuntime()
      ? await listen<AvailableUpdateInfo | null>("t3-update-available", (ev) => {
          set({
            availableUpdate: ev.payload,
            updateStatus: ev.payload ? "available" : "idle",
          });
        })
      : () => {};

    let startupUpdateTimer: ReturnType<typeof setTimeout> | null = null;
    let periodicUpdateTimer: ReturnType<typeof setInterval> | null = null;
    if (options?.checkUpdates && isTauriRuntime()) {
      startupUpdateTimer = setTimeout(() => {
        if (get().settings.autoCheckUpdates) {
          void get().checkForUpdates({ silent: true });
        }
      }, 4000);

      periodicUpdateTimer = setInterval(() => {
        if (get().settings.autoCheckUpdates) {
          void get().checkForUpdates({ silent: true });
        }
      }, 4 * 60 * 60 * 1000);
    }

    return () => {
      unlistenSnap();
      unlistenSettings();
      unlistenAlerts();
      unlistenUpdate();
      if (alertTimer) clearTimeout(alertTimer);
      if (startupUpdateTimer) clearTimeout(startupUpdateTimer);
      if (periodicUpdateTimer) clearInterval(periodicUpdateTimer);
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

  checkForUpdates: async (options) => {
    const silent = options?.silent ?? false;
    if (!isTauriRuntime()) {
      if (!silent) {
        set({
          updateStatus: "idle",
          updateMessage: "Auto-updates run in installed desktop builds",
        });
      }
      return;
    }

    if (get().updateStatus === "downloading" || get().updateStatus === "installing") {
      return;
    }

    if (!silent) {
      set({ updateStatus: "checking", updateMessage: null, updateProgress: null });
    }

    try {
      const update = await check();
      if (!update) {
        pendingUpdateHandle = null;
        set({
          availableUpdate: null,
          updateStatus: silent ? "idle" : "up-to-date",
          updateMessage: silent ? null : `You're on the latest version (v${get().appVersion})`,
        });
        return;
      }

      pendingUpdateHandle = update;
      const dismissedVersion =
        typeof localStorage !== "undefined"
          ? localStorage.getItem("t3-peek-dismissed-update")
          : null;
      const info: AvailableUpdateInfo = {
        version: update.version,
        body: update.body,
        date: update.date,
      };
      set({
        availableUpdate: info,
        updateStatus: "available",
        updateMessage: `T3 Peek v${update.version} is ready to install`,
      });
      void emit("t3-update-available", info);
      // Automatically surface the update prompt on app open or OS startup (once per new version)
      if (silent && dismissedVersion !== update.version) {
        void openSettingsWindowIpc();
      }
    } catch (err) {
      if (!silent) {
        set({
          updateStatus: "error",
          updateMessage:
            err instanceof Error
              ? err.message
              : "Could not reach release server — check again later",
        });
      }
    }
  },

  installAvailableUpdate: async () => {
    if (!isTauriRuntime()) return;
    try {
      let handle = pendingUpdateHandle;
      if (!handle) {
        handle = await check();
      }
      if (!handle) {
        set({
          availableUpdate: null,
          updateStatus: "up-to-date",
          updateMessage: `Already up to date (v${get().appVersion})`,
        });
        return;
      }

      set({
        updateStatus: "downloading",
        updateProgress: 0,
        updateMessage: `Downloading v${handle.version}…`,
      });

      let contentLength = 0;
      let downloaded = 0;
      await handle.downloadAndInstall((event) => {
        if (event.event === "Started") {
          contentLength = event.data.contentLength ?? 0;
          downloaded = 0;
          set({ updateProgress: 0 });
        } else if (event.event === "Progress") {
          downloaded += event.data.chunkLength;
          if (contentLength > 0) {
            const pct = Math.min(99, Math.round((downloaded / contentLength) * 100));
            set({ updateProgress: pct, updateMessage: `Downloading v${handle.version} (${pct}%)…` });
          }
        } else if (event.event === "Finished") {
          set({
            updateStatus: "installing",
            updateProgress: 100,
            updateMessage: `Installing v${handle.version} & restarting…`,
          });
        }
      });

      await relaunch();
    } catch (err) {
      set({
        updateStatus: "error",
        updateProgress: null,
        updateMessage: err instanceof Error ? err.message : String(err),
      });
    }
  },

  dismissUpdateBanner: () => {
    const ver = get().availableUpdate?.version;
    if (ver && typeof localStorage !== "undefined") {
      localStorage.setItem("t3-peek-dismissed-update", ver);
    }
    set({ availableUpdate: null, updateStatus: "idle" });
    if (isTauriRuntime()) {
      void emit("t3-update-available", null);
    }
  },

  clearRecentAlert: () => set({ recentAlert: null }),
}));

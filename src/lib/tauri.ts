import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import {
  DEFAULT_SETTINGS,
  type AlertEvent,
  type DisplayMonitorInfo,
  type EnvironmentSummary,
  type MonitorSettings,
  type MonitorSnapshot,
  type RemoteTestResult,
  type RemoteVmConfig,
  type TaskbarMetrics,
} from "./types";

export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

export function createPreviewSnapshot(): MonitorSnapshot {
  const now = Date.now();
  return {
    generatedAt: new Date(now).toISOString(),
    serverOnline: true,
    serverVersion: "0.1.12",
    serverStartedAt: new Date(now - 3_600_000 * 3).toISOString(),
    dataDir: "~/.t3/userdata",
    workingCount: 2,
    attentionCount: 1,
    subagentActiveCount: 3,
    workflowActiveCount: 1,
    completedTodayCount: 14,
    failedRecentCount: 1,
    eventsPerMinute: 18,
    activitySeries: [
      1, 0, 2, 4, 3, 2, 1, 0, 3, 5, 6, 4, 2, 3, 5,
      8, 6, 4, 3, 2, 4, 7, 9, 5, 4, 6, 8, 5, 7, 6,
    ],
    providerLimits: [
      {
        id: "antigravity",
        driver: "antigravity",
        label: "Antigravity",
        shortLabel: "AG",
        accentColor: "#38bdf8",
        quotaReached: false,
        windows: [
          {
            id: "5h",
            label: "5h",
            windowDurationMins: 300,
            checkedAt: new Date(now).toISOString(),
            usedPercent: 17,
            resetsAt: new Date(now + 3_600_000 * 2).toISOString(),
            isExact: true,
            detail: "Gemini · 5-hour",
            pool: "Gemini",
            isShared: false,
          },
          {
            id: "7d",
            label: "7d",
            windowDurationMins: 10080,
            checkedAt: new Date(now).toISOString(),
            usedPercent: 12,
            resetsAt: new Date(now + 86_400_000 * 5).toISOString(),
            isExact: true,
            detail: "Gemini · Weekly",
            pool: "Gemini",
            isShared: false,
          },
        ],
        sharedWindows: [
          {
            id: "shared-5h",
            label: "5h",
            windowDurationMins: 300,
            checkedAt: new Date(now).toISOString(),
            usedPercent: 0,
            resetsAt: null,
            isExact: true,
            detail: "Claude & GPT (shared) · 5-hour",
            pool: "Claude & GPT (shared)",
            isShared: true,
          },
          {
            id: "shared-7d",
            label: "7d",
            windowDurationMins: 10080,
            checkedAt: new Date(now).toISOString(),
            usedPercent: 50,
            resetsAt: new Date(now + 86_400_000 * 4).toISOString(),
            isExact: true,
            detail: "Claude & GPT (shared) · Weekly",
            pool: "Claude & GPT (shared)",
            isShared: true,
          },
        ],
      },
      {
        id: "claudeAgent",
        driver: "claudeAgent",
        label: "Claude",
        shortLabel: "CL",
        accentColor: "#f97316",
        quotaReached: false,
        windows: [
          {
            id: "5h",
            label: "5h",
            windowDurationMins: 300,
            checkedAt: new Date(now).toISOString(),
            usedPercent: 28,
            resetsAt: new Date(now + 3_600_000 * 3).toISOString(),
            isExact: true,
            detail: "Claude session quota",
          },
          {
            id: "7d",
            label: "7d",
            windowDurationMins: 10080,
            checkedAt: new Date(now).toISOString(),
            usedPercent: 52,
            resetsAt: new Date(now + 86_400_000 * 4).toISOString(),
            isExact: true,
            detail: "Claude weekly quota",
          },
        ],
      },
      {
        id: "codex",
        driver: "codex",
        label: "Codex",
        shortLabel: "CX",
        accentColor: "#22c55e",
        quotaReached: false,
        windows: [
          {
            id: "5h",
            label: "5h",
            windowDurationMins: 300,
            checkedAt: new Date(now).toISOString(),
            usedPercent: 16,
            resetsAt: new Date(now + 3_600_000 * 3).toISOString(),
            isExact: true,
            detail: "Codex session quota",
          },
          {
            id: "7d",
            label: "7d",
            windowDurationMins: 10080,
            checkedAt: new Date(now).toISOString(),
            usedPercent: 34,
            resetsAt: new Date(now + 86_400_000 * 4).toISOString(),
            isExact: true,
            detail: "Codex weekly quota",
          },
        ],
      },
    ],
    environments: [
      {
        id: "local",
        label: "Local",
        kind: "local",
        status: "online",
        url: null,
        sshHost: null,
        workingCount: 1,
        attentionCount: 1,
        lastUpdatedAt: new Date(now).toISOString(),
        lastError: null,
      },
      {
        id: "oci-vm-preview",
        label: "OCI · arm-worker-1",
        kind: "ssh_vm",
        status: "online",
        url: null,
        sshHost: "ubuntu@oci-arm-vm",
        workingCount: 1,
        attentionCount: 0,
        lastUpdatedAt: new Date(now - 4_000).toISOString(),
        lastError: null,
      },
      {
        id: "oci-peer-preview",
        label: "t3-code-connector",
        kind: "linked_peer",
        status: "reachable",
        url: "https://relay.t3coderelay.com",
        sshHost: null,
        workingCount: 0,
        attentionCount: 0,
        lastUpdatedAt: new Date(now - 9_000).toISOString(),
        lastError: null,
      },
    ],
    threads: [
      {
        threadId: "preview-attn-1",
        projectId: "proj-1",
        projectTitle: "t3-monitor",
        workspaceRoot: "C:/Users/Dr.C/.t3/projects/t3-monitor",
        title: "Approve Windows taskbar dock & release pipeline",
        status: "waiting",
        environmentId: "local",
        environmentLabel: "Local",
        isRemote: false,
        provider: "antigravity",
        model: "gemini-4-neon",
        branch: "master",
        activeRunId: "run-1",
        startedAt: new Date(now - 245_000).toISOString(),
        updatedAt: new Date(now - 2_000).toISOString(),
        pendingRequestCount: 1,
        pendingRequestKind: "approval",
        activeSubagents: 0,
        isSubagentThread: false,
      },
      {
        threadId: "preview-run-1",
        projectId: "proj-1",
        projectTitle: "t3-monitor",
        workspaceRoot: "C:/Users/Dr.C/.t3/projects/t3-monitor",
        title: "Build Cleanmeter-inspired HUD pills & popover",
        status: "running",
        environmentId: "local",
        environmentLabel: "Local",
        isRemote: false,
        provider: "antigravity",
        model: "gemini-4-neon",
        branch: "master",
        activeRunId: "run-2",
        startedAt: new Date(now - 412_000).toISOString(),
        updatedAt: new Date(now - 1_000).toISOString(),
        pendingRequestCount: 0,
        pendingRequestKind: null,
        activeSubagents: 2,
        isSubagentThread: false,
      },
      {
        threadId: "preview-oci-1",
        projectId: "proj-2",
        projectTitle: "grokbot-eval",
        workspaceRoot: "/home/ubuntu/grokbot",
        title: "Run nightly evaluation suite on OCI ARM64",
        status: "running",
        environmentId: "oci-vm-preview",
        environmentLabel: "OCI · t3-code-connector",
        isRemote: true,
        provider: "antigravity",
        model: "gemini-4-hydrogen",
        branch: "main",
        activeRunId: "run-oci-1",
        startedAt: new Date(now - 1_240_000).toISOString(),
        updatedAt: new Date(now - 5_000).toISOString(),
        pendingRequestCount: 0,
        pendingRequestKind: null,
        activeSubagents: 1,
        isSubagentThread: false,
      },
      {
        threadId: "preview-done-1",
        projectId: "proj-3",
        projectTitle: "reels-pipeline",
        workspaceRoot: "C:/Users/Dr.C/.t3/projects/reels-pipeline",
        title: "Split subtitle tracks and render preview clips",
        status: "completed",
        environmentId: "local",
        environmentLabel: "Local",
        isRemote: false,
        provider: "antigravity",
        model: "gemini-4-neon",
        branch: "main",
        activeRunId: "run-3",
        startedAt: new Date(now - 1_900_000).toISOString(),
        updatedAt: new Date(now - 680_000).toISOString(),
        pendingRequestCount: 0,
        pendingRequestKind: null,
        activeSubagents: 0,
        isSubagentThread: false,
      },
    ],
  };
}

export async function fetchSnapshot(): Promise<MonitorSnapshot> {
  if (!isTauriRuntime()) return createPreviewSnapshot();
  return invoke<MonitorSnapshot>("get_snapshot");
}

export async function fetchSettings(): Promise<MonitorSettings> {
  if (!isTauriRuntime()) return DEFAULT_SETTINGS;
  return invoke<MonitorSettings>("get_settings");
}

export async function saveSettingsIpc(
  settings: MonitorSettings,
  resetFloatingOffset = false,
): Promise<MonitorSettings> {
  if (!isTauriRuntime()) return settings;
  return invoke<MonitorSettings>("save_settings", { settings, resetFloatingOffset });
}

export function dragOverlay(action: "start" | "move" | "finish" | "cancel"): Promise<void> {
  return invoke("drag_overlay", { action });
}

export async function resetSettingsIpc(): Promise<MonitorSettings> {
  if (!isTauriRuntime()) return DEFAULT_SETTINGS;
  return invoke<MonitorSettings>("reset_settings");
}

export async function fetchMonitors(): Promise<DisplayMonitorInfo[]> {
  if (!isTauriRuntime()) {
    return [
      {
        index: 0,
        name: "Primary Display",
        width: 2560,
        height: 1440,
        x: 0,
        y: 0,
        scaleFactor: 1.25,
        isPrimary: true,
      },
    ];
  }
  return invoke<DisplayMonitorInfo[]>("get_monitors");
}

export async function fetchTaskbarMetrics(): Promise<TaskbarMetrics> {
  if (!isTauriRuntime()) {
    return {
      availableWidth: 300,
      taskbarHeight: 44,
      detected: true,
    };
  }
  return invoke<TaskbarMetrics>("get_taskbar_metrics");
}

export async function syncOverlayDimensions(
  width: number,
  height: number,
  popoverOpen: boolean,
): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("set_overlay_dimensions", { width, height, popoverOpen });
}

export async function toggleOverlayIpc(): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("toggle_overlay");
}

export async function setClickThroughLockedIpc(locked: boolean): Promise<MonitorSettings> {
  if (!isTauriRuntime()) return { ...DEFAULT_SETTINGS, clickThroughLocked: locked };
  return invoke<MonitorSettings>("set_click_through_locked", { locked });
}

export async function openSettingsWindowIpc(): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("open_settings_window");
}

export async function openInT3Ipc(
  workspaceRoot: string | null,
  threadId: string | null,
): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("open_in_t3", { workspaceRoot, threadId });
}

export async function testRemoteVmIpc(vm: RemoteVmConfig): Promise<RemoteTestResult> {
  if (!isTauriRuntime()) {
    return {
      ok: true,
      message: `Preview mode: simulated connection to ${vm.label} (${vm.sshTarget})`,
      workingCount: 1,
      threadCount: 4,
      latencyMs: 142,
    };
  }
  return invoke<RemoteTestResult>("test_remote_vm", { vm });
}

export async function discoverLinkedEnvironmentsIpc(): Promise<EnvironmentSummary[]> {
  if (!isTauriRuntime()) return createPreviewSnapshot().environments.filter((e) => e.kind !== "local");
  return invoke<EnvironmentSummary[]>("discover_linked_environments");
}

export async function getAutoStartIpc(): Promise<boolean> {
  if (!isTauriRuntime()) return false;
  return invoke<boolean>("get_auto_start");
}

export async function setAutoStartIpc(enabled: boolean): Promise<boolean> {
  if (!isTauriRuntime()) return enabled;
  return invoke<boolean>("set_auto_start", { enabled });
}

export async function getAppVersionIpc(): Promise<string> {
  if (!isTauriRuntime()) return "0.1.5";
  return invoke<string>("get_app_version");
}

export async function getPlatformIpc(): Promise<string> {
  if (!isTauriRuntime()) return "windows";
  return invoke<string>("get_platform");
}

export async function listenSnapshot(
  cb: (snapshot: MonitorSnapshot) => void,
): Promise<UnlistenFn> {
  if (!isTauriRuntime()) return () => {};
  return listen<MonitorSnapshot>("t3-snapshot", (e) => cb(e.payload));
}

export async function listenSettings(
  cb: (settings: MonitorSettings) => void,
): Promise<UnlistenFn> {
  if (!isTauriRuntime()) return () => {};
  return listen<MonitorSettings>("t3-settings-changed", (e) => cb(e.payload));
}

export async function listenAlerts(cb: (alert: AlertEvent) => void): Promise<UnlistenFn> {
  if (!isTauriRuntime()) return () => {};
  return listen<AlertEvent>("t3-alert", (e) => cb(e.payload));
}

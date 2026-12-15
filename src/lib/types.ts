export type PlacementMode = "floating" | "taskbar";
export type Orientation = "horizontal" | "vertical";
export type ScreenAnchor =
  | "topLeft"
  | "topCenter"
  | "topRight"
  | "middleLeft"
  | "middleRight"
  | "bottomLeft"
  | "bottomCenter"
  | "bottomRight";
export type TaskbarSide = "leftOfTray" | "leftEdge" | "centerRight";
export type ThemeMode = "dark" | "light";
export type GaugeStyle = "ring" | "bar" | "minimal";
export type HudPreset = "essential" | "standard" | "custom";
export type PillFont = "instrument" | "dmSans" | "jakarta" | "inter" | "sfPro";

export const PILL_FONT_STACKS: Record<PillFont, { label: string; family: string }> = {
  instrument: {
    label: "Instrument Sans",
    family: '"Instrument Sans", system-ui, -apple-system, sans-serif',
  },
  dmSans: {
    label: "DM Sans",
    family: '"DM Sans", system-ui, -apple-system, sans-serif',
  },
  jakarta: {
    label: "Plus Jakarta Sans",
    family: '"Plus Jakarta Sans", system-ui, -apple-system, sans-serif',
  },
  inter: {
    label: "Inter",
    family: '"Inter", system-ui, -apple-system, sans-serif',
  },
  sfPro: {
    label: "SF Pro",
    family: '"SF Pro Display", -apple-system, BlinkMacSystemFont, system-ui, sans-serif',
  },
};

export interface TaskbarMetrics {
  availableWidth: number;
  taskbarHeight: number;
  detected: boolean;
}

export interface ThreadSummary {
  threadId: string;
  projectId: string | null;
  projectTitle: string;
  workspaceRoot: string | null;
  title: string;
  status: "running" | "waiting" | "completed" | "failed" | "interrupted" | "idle" | string;
  environmentId: string;
  environmentLabel: string;
  isRemote: boolean;
  provider: string | null;
  model: string | null;
  branch: string | null;
  activeRunId: string | null;
  startedAt: string | null;
  updatedAt: string;
  pendingRequestCount: number;
  pendingRequestKind: string | null;
  activeSubagents: number;
  isSubagentThread: boolean;
}

export interface EnvironmentSummary {
  id: string;
  label: string;
  kind: "local" | "linked_peer" | "ssh_vm" | string;
  status: "online" | "reachable" | "offline" | "error" | string;
  url: string | null;
  sshHost: string | null;
  workingCount: number;
  attentionCount: number;
  lastUpdatedAt: string | null;
  lastError: string | null;
}

export type ProviderQuotaMode = "usage" | "remaining";

export interface ProviderLimitWindow {
  id: string;
  label: string;
  usedPercent: number;
  windowDurationMins?: number;
  checkedAt?: string;
  resetsAt: string | null;
  isExact: boolean;
  detail: string;
  pool?: string;
  isShared?: boolean;
}

export interface ProviderLimitSummary {
  id: string;
  driver: string;
  label: string;
  shortLabel: string;
  accentColor: string;
  quotaReached: boolean;
  rateLimitResetsAt?: string;
  windows: ProviderLimitWindow[];
  sharedWindows?: ProviderLimitWindow[];
}

export interface MonitorSnapshot {
  generatedAt: string;
  serverOnline: boolean;
  serverVersion: string | null;
  serverStartedAt: string | null;
  dataDir: string;
  workingCount: number;
  attentionCount: number;
  subagentActiveCount: number;
  workflowActiveCount: number;
  completedTodayCount: number;
  failedRecentCount: number;
  threads: ThreadSummary[];
  environments: EnvironmentSummary[];
  providerLimits: ProviderLimitSummary[];
  activitySeries: number[];
  eventsPerMinute: number;
}

export interface RemoteVmConfig {
  id: string;
  label: string;
  sshTarget: string;
  sshPort: number;
  sshKeyPath: string | null;
  remoteT3DataDir: string;
  enabled: boolean;
  pollIntervalSec: number;
}

export interface MonitorSettings {
  overlayVisible: boolean;
  clickThroughLocked: boolean;
  placementMode: PlacementMode;
  orientation: Orientation;
  anchor: ScreenAnchor;
  floatingOffset: { monitorName: string; anchor: ScreenAnchor; x: number; y: number } | null;
  taskbarSide: TaskbarSide;
  taskbarOffsetX: number;
  monitorIndex: number;
  themeMode: ThemeMode;
  gaugeStyle: GaugeStyle;
  hudPreset: HudPreset;
  pillFont: PillFont;
  pillOpacity: number;
  backdropBlur: boolean;
  pillShadow: boolean;
  taskbarAutoFit: boolean;
  taskbarKeepVisibleWhenIdle: boolean;
  scrollThreadTitle: boolean;
  stableTickerWidth: boolean;
  autoCheckUpdates: boolean;
  labelFontSize: number;
  valueFontSize: number;
  showWorkingPill: boolean;
  showAttentionPill: boolean;
  showSubagentsPill: boolean;
  showTickerPill: boolean;
  showSparklinePill: boolean;
  showRemoteBadge: boolean;
  showProviderLimits: boolean;
  providerQuotaMode: ProviderQuotaMode;
  showDockQuotaLabel: boolean;
  showQuotaPace: boolean;
  pollingIntervalMs: number;
  t3DataDirOverride: string | null;
  includeLinkedEnvironments: boolean;
  discoverLinkedPeersOverSsh: boolean;
  remoteVms: RemoteVmConfig[];
  alertOnComplete: boolean;
  alertOnFailure: boolean;
  alertOnAttention: boolean;
  enableSoundCues: boolean;
  soundVolume: number;
  enableOsNotifications: boolean;
  toggleOverlayShortcut: string;
  toggleLockShortcut: string;
}

export interface AlertEvent {
  id: string;
  kind: "completed" | "failed" | "attention" | string;
  threadId: string;
  title: string;
  projectTitle: string;
  environmentLabel: string;
  timestamp: string;
}

export interface DisplayMonitorInfo {
  index: number;
  name: string;
  width: number;
  height: number;
  x: number;
  y: number;
  scaleFactor: number;
  isPrimary: boolean;
}

export interface RemoteTestResult {
  ok: boolean;
  message: string;
  workingCount: number;
  threadCount: number;
  latencyMs: number;
}

export const DEFAULT_SETTINGS: MonitorSettings = {
  overlayVisible: true,
  clickThroughLocked: false,
  placementMode: "floating",
  orientation: "horizontal",
  anchor: "topCenter",
  floatingOffset: null,
  taskbarSide: "leftOfTray",
  taskbarOffsetX: 12,
  monitorIndex: 0,
  themeMode: "dark",
  gaugeStyle: "ring",
  hudPreset: "standard",
  pillFont: "instrument",
  pillOpacity: 0.42,
  backdropBlur: true,
  pillShadow: true,
  taskbarAutoFit: true,
  taskbarKeepVisibleWhenIdle: false,
  scrollThreadTitle: false,
  stableTickerWidth: true,
  autoCheckUpdates: true,
  labelFontSize: 11,
  valueFontSize: 13,
  showWorkingPill: true,
  showAttentionPill: false,
  showSubagentsPill: false,
  showTickerPill: true,
  showSparklinePill: true,
  showRemoteBadge: true,
  showProviderLimits: true,
  providerQuotaMode: "usage",
  showDockQuotaLabel: false,
  showQuotaPace: true,
  pollingIntervalMs: 1000,
  t3DataDirOverride: null,
  includeLinkedEnvironments: true,
  discoverLinkedPeersOverSsh: false,
  remoteVms: [],
  alertOnComplete: true,
  alertOnFailure: true,
  alertOnAttention: true,
  enableSoundCues: true,
  soundVolume: 0.45,
  enableOsNotifications: true,
  toggleOverlayShortcut: "CommandOrControl+Shift+M",
  toggleLockShortcut: "CommandOrControl+Shift+L",
};

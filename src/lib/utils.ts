import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";
import type { DisplayMonitorInfo, MonitorSettings, ProviderLimitWindow, ProviderQuotaMode } from "./types";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function getFloatingOffset(settings: MonitorSettings, monitors: DisplayMonitorInfo[]) {
  const display = monitors.find((monitor) => monitor.index === settings.monitorIndex) ?? monitors[0];
  const offset = settings.floatingOffset;
  return offset && offset.monitorName === display?.name ? offset : null;
}

export function formatElapsed(isoStart: string | null, nowMs = Date.now()): string {
  if (!isoStart) return "--:--";
  const started = Date.parse(isoStart);
  if (Number.isNaN(started)) return "--:--";
  const diffSec = Math.max(0, Math.floor((nowMs - started) / 1000));
  const hrs = Math.floor(diffSec / 3600);
  const mins = Math.floor((diffSec % 3600) / 60);
  const secs = diffSec % 60;
  if (hrs > 0) {
    return `${hrs}h ${String(mins).padStart(2, "0")}m`;
  }
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export function formatRelativeTime(isoDate: string | null, nowMs = Date.now()): string {
  if (!isoDate) return "just now";
  const ts = Date.parse(isoDate);
  if (Number.isNaN(ts)) return "just now";
  const diffSec = Math.max(0, Math.floor((nowMs - ts) / 1000));
  if (diffSec < 10) return "just now";
  if (diffSec < 60) return `${diffSec}s ago`;
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.floor(hrs / 24)}d ago`;
}

export function compactModelName(model: string | null): string {
  if (!model) return "";
  return model
    .replace(/^anthropic\//, "")
    .replace(/^openai\//, "")
    .replace(/^google\//, "")
    .replace(/-202\d{5}$/, "");
}

export function truncateLabel(text: string, maxLen: number): string {
  const cleaned = text.replace(/\s+/g, " ").trim();
  if (cleaned.length <= maxLen) return cleaned;
  return `${cleaned.slice(0, Math.max(1, maxLen - 1)).trimEnd()}…`;
}

export function formatResetCountdown(isoDate: string | null, nowMs = Date.now()): string | null {
  if (!isoDate) return null;
  const target = Date.parse(isoDate);
  if (Number.isNaN(target)) return null;
  const diffSec = Math.floor((target - nowMs) / 1000);
  if (diffSec <= 0) return null;
  const days = Math.floor(diffSec / 86_400);
  const hours = Math.floor((diffSec % 86_400) / 3_600);
  const mins = Math.floor((diffSec % 3_600) / 60);
  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return `${hours}h ${mins}m`;
  return `${Math.max(1, mins)}m`;
}

export function providerQuotaPercent(
  window: Pick<ProviderLimitWindow, "isExact" | "usedPercent">,
  mode: ProviderQuotaMode,
): number | null {
  if (!window.isExact || !Number.isFinite(window.usedPercent)) return null;
  const used = Math.max(0, Math.min(100, window.usedPercent));
  if (used < 0.1 || used > 99.9) return mode === "remaining" ? 100 - used : used;
  const tenths = Math.round(used * 10);
  return (mode === "remaining" ? 1000 - tenths : tenths) / 10;
}

export function quotaPace(
  window: Pick<ProviderLimitWindow, "windowDurationMins" | "checkedAt" | "resetsAt" | "usedPercent" | "isExact">,
  mode: ProviderQuotaMode,
  nowMs: number,
) {
  const { windowDurationMins: minutes, resetsAt, usedPercent } = window;
  if (!window.isExact || !Number.isFinite(usedPercent) || usedPercent < 0 || usedPercent >= 100 ||
      !minutes || !Number.isSafeInteger(minutes) || minutes <= 0 || !resetsAt) return null;

  const duration = minutes * 60000;
  const left = Date.parse(resetsAt) - nowMs;
  if (!Number.isFinite(left) || left <= 0 || left > duration) return null;

  const remaining = (left / duration) * 100;
  const elapsed = 100 - remaining;
  const marker = mode === "remaining" ? remaining : elapsed;
  const time = `${Math.round(elapsed * 10) / 10}% elapsed`;
  // The reset clock stays meaningful even when usage polling is paused.
  const age = nowMs - Date.parse(window.checkedAt ?? "");
  if (!Number.isFinite(age) || age < -15000 || age > Math.min(20 * 60000, duration - left)) {
    return { marker, fresh: false, hint: `${time} · Waiting for a fresh usage reading` };
  }
  const used = formatQuotaPercent(providerQuotaPercent(window, "usage"));
  // Allow one percentage point either side of even consumption.
  const delta = Math.round(usedPercent * 10) - Math.round(elapsed * 10);
  const status = delta < -10 ? "🟢 Below pace" : delta > 10 ? "🔴 Above pace" : "🟡 On pace";
  return { marker, fresh: true, hint: `${time} · ${used} used ${status}` };
}

export function dockQuotaLabel(label: string): string {
  return label === "Weekly" ? "7d" : label;
}

export function formatQuotaPercent(percent: number | null): string {
  if (percent === null) return "—";
  if (percent > 0 && percent < 0.1) return "<0.1%";
  if (percent > 99.9 && percent < 100) return ">99.9%";
  return `${percent}%`;
}

export function formatProviderRateLimit(resetsAt?: string, nowMs = Date.now()): string | null {
  const countdown = formatResetCountdown(resetsAt ?? null, nowMs);
  return countdown ? `Provider rate limited · resets in ${countdown}` : null;
}

export function formatQuotaWindow(
  window: ProviderLimitWindow,
  mode: ProviderQuotaMode,
  nowMs = Date.now(),
  pace?: ReturnType<typeof quotaPace>,
): string {
  const percent = providerQuotaPercent(window, mode);
  if (percent === null) return window.detail || "No live quota data yet";
  const reset = formatResetCountdown(window.resetsAt, nowMs);
  return [
    window.detail,
    (!pace?.fresh || mode === "remaining") && `${formatQuotaPercent(percent)} ${mode === "remaining" ? "remaining" : "used"}`,
    reset && `Resets in ${reset}`,
    pace?.hint,
  ].filter(Boolean).join("\n");
}

/**
 * Computes how long (in ms) provider quota percentages should remain visible after the cursor
 * withdraws from (or near) the limits pill, scaling between ~1.0s and ~2.4s based on user intent.
 */
export function computeLimitsRevealLingerMs(
  dwellMs: number,
  options?: { clicked?: boolean; directHover?: boolean },
): number {
  if (options?.clicked) return 2400;
  const clampedDwell = Math.max(0, dwellMs);
  if (clampedDwell < 150) {
    return options?.directHover ? 1200 : 1000;
  }
  const progress = Math.min(1, (clampedDwell - 150) / 550);
  return Math.round(1200 + progress * 1200);
}

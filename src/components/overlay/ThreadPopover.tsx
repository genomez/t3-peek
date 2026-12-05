import React, { useMemo, useState } from "react";
import { ArrowUpRight, Download, Loader2, X } from "lucide-react";
import {
  openInT3Ipc,
  openSettingsWindowIpc,
  setClickThroughLockedIpc,
} from "@/lib/tauri";
import type { MonitorSettings, MonitorSnapshot, ThreadSummary } from "@/lib/types";
import { cn, compactModelName, formatElapsed, formatRelativeTime, truncateLabel } from "@/lib/utils";
import { useMonitorStore } from "@/stores/monitor-store";

interface ThreadPopoverProps {
  snapshot: MonitorSnapshot;
  settings: MonitorSettings;
  nowMs: number;
  expandUpward: boolean;
  onClose: () => void;
  onTogglePlacement?: () => void;
  previewMode?: boolean;
}

type FilterTab = "all" | "active" | "waiting" | "cloud";

export const ThreadPopover: React.FC<ThreadPopoverProps> = ({
  snapshot,
  settings,
  nowMs,
  expandUpward,
  onClose,
  onTogglePlacement,
  previewMode = false,
}) => {
  const [filter, setFilter] = useState<FilterTab>("all");
  const platform = useMonitorStore((s) => s.platform);
  const availableUpdate = useMonitorStore((s) => s.availableUpdate);
  const updateStatus = useMonitorStore((s) => s.updateStatus);
  const installAvailableUpdate = useMonitorStore((s) => s.installAvailableUpdate);
  const dark = settings.themeMode === "dark";
  const updating = updateStatus === "downloading" || updateStatus === "installing";

  const remoteEnvs = useMemo(
    () => snapshot.environments.filter((e) => e.kind !== "local"),
    [snapshot.environments],
  );

  const hasRemote = useMemo(
    () => snapshot.threads.some((t) => t.isRemote) || remoteEnvs.length > 0,
    [remoteEnvs.length, snapshot.threads],
  );

  const mainThreads = useMemo(
    () => snapshot.threads.filter((t) => !t.isSubagentThread),
    [snapshot.threads],
  );

  const activeThreads = useMemo(
    () => mainThreads.filter((t) => t.status === "running" || t.status === "waiting"),
    [mainThreads],
  );

  const waitingThreads = useMemo(
    () => mainThreads.filter((t) => t.pendingRequestCount > 0 || t.status === "waiting"),
    [mainThreads],
  );

  const visibleThreads = useMemo(() => {
    if (filter === "active") return activeThreads;
    if (filter === "waiting") return waitingThreads;
    if (filter === "cloud") return mainThreads.filter((t) => t.isRemote);
    return mainThreads.slice(0, 10);
  }, [activeThreads, filter, mainThreads, waitingThreads]);

  const handleOpenThread = (t: ThreadSummary) => {
    if (previewMode) return;
    void openInT3Ipc(t.workspaceRoot, t.threadId);
  };

  const borderCol = dark ? "rgba(255, 255, 255, 0.08)" : "rgba(12, 17, 29, 0.09)";
  const textPrimary = dark ? "#f4f4f5" : "#0c111d";
  const textSecondary = dark ? "#a1a1aa" : "#52525b";
  const textMuted = dark ? "#71717a" : "#71717a";

  return (
    <div
      className={cn(
        "w-[380px] max-w-[calc(100vw-16px)] rounded-[14px] overflow-hidden",
        expandUpward ? "popover-enter-up mb-2" : "popover-enter-down mt-2",
      )}
      style={{
        backgroundColor: dark ? "rgba(20, 20, 23, 0.96)" : "rgba(255, 255, 255, 0.98)",
        border: `1px solid ${borderCol}`,
        backdropFilter: settings.backdropBlur ? "blur(20px)" : undefined,
        color: textPrimary,
        boxShadow: dark
          ? "0 16px 40px rgba(0, 0, 0, 0.45)"
          : "0 12px 32px rgba(12, 17, 29, 0.14)",
      }}
    >
      {/* Header */}
      <div
        className="flex items-center justify-between px-4 pt-3 pb-2"
        style={{ borderBottom: `1px solid ${borderCol}` }}
      >
        <div className="flex items-baseline gap-2.5 min-w-0">
          <span className="font-display text-[13.5px] font-medium">Threads</span>
          <span className="font-mono-num text-[11px]" style={{ color: textMuted }}>
            {activeThreads.length} active · {snapshot.completedTodayCount} today
          </span>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close thread list"
          className="pressable rounded-md p-1 -mr-1 cursor-pointer"
          style={{ color: textMuted }}
        >
          <X className="w-3.5 h-3.5" strokeWidth={1.6} />
        </button>
      </div>

      {/* Update Banner inside Drawer when a newer release is available */}
      {availableUpdate && !previewMode && (
        <div
          className="flex items-center justify-between gap-2 px-4 py-2 text-[11.5px]"
          style={{
            borderBottom: `1px solid ${borderCol}`,
            backgroundColor: dark ? "rgba(34, 197, 94, 0.08)" : "rgba(22, 163, 74, 0.07)",
          }}
        >
          <span className="truncate font-medium" style={{ color: textPrimary }}>
            T3 Peek v{availableUpdate.version} available
          </span>
          <button
            type="button"
            disabled={updating}
            onClick={() => void installAvailableUpdate()}
            className="pressable inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-medium cursor-pointer shrink-0 disabled:opacity-60"
            style={{
              backgroundColor: dark ? "#f4f4f5" : "#0c111d",
              color: dark ? "#101012" : "#ffffff",
            }}
          >
            {updating ? (
              <Loader2 className="w-3 h-3 animate-spin" />
            ) : (
              <Download className="w-3 h-3" strokeWidth={1.8} />
            )}
            {updating ? "Updating…" : "Update"}
          </button>
        </div>
      )}

      {/* Quiet Underline Filter Tabs */}
      <div
        className="flex items-center gap-4 px-4"
        style={{ borderBottom: `1px solid ${borderCol}` }}
      >
        {(
          [
            ["all", "All"],
            ["active", `Active (${activeThreads.length})`],
            ["waiting", `Waiting (${waitingThreads.length})`],
            ...(hasRemote ? [["cloud", "Cloud"]] : []),
          ] as [FilterTab, string][]
        ).map(([key, label]) => {
          const active = filter === key;
          return (
            <button
              key={key}
              type="button"
              onClick={() => setFilter(key)}
              className="relative py-2 text-[12px] font-medium cursor-pointer transition-colors"
              style={{ color: active ? textPrimary : textMuted }}
            >
              {label}
              {active && (
                <span
                  className="absolute inset-x-0 bottom-0 h-[1.5px]"
                  style={{ backgroundColor: textPrimary }}
                />
              )}
            </button>
          );
        })}
      </div>

      {/* Clean Thread Rows */}
      <div className="max-h-[288px] overflow-y-auto py-1">
        {filter === "cloud" && remoteEnvs.length > 0 && (
          <div
            className="px-4 py-2 space-y-1.5"
            style={{ borderBottom: `1px solid ${borderCol}` }}
          >
            {remoteEnvs.map((env) => {
              const online = env.status === "online" || env.status === "reachable";
              const statusLabel = !online
                ? env.status === "error"
                  ? "Error"
                  : "Offline"
                : env.attentionCount > 0
                  ? `${env.attentionCount} waiting`
                  : env.workingCount > 0
                    ? `${env.workingCount} running`
                    : env.kind === "ssh_vm"
                      ? "Connected · Idle"
                      : "Connected";
              return (
                <div
                  key={env.id}
                  className="flex items-center justify-between gap-2 text-[11.5px]"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className={cn(
                        "h-1.5 w-1.5 rounded-full shrink-0",
                        online && env.workingCount > 0 && "vm-dot-pulse",
                      )}
                      style={{
                        backgroundColor: !online
                          ? "#ef4444"
                          : env.workingCount > 0
                            ? "#14b8a6"
                            : env.attentionCount > 0
                              ? "#eab308"
                              : "#22c55e",
                      }}
                    />
                    <span className="font-medium truncate" style={{ color: textPrimary }}>
                      {env.label}
                    </span>
                  </div>
                  <span
                    className="font-mono-num shrink-0"
                    style={{
                      color: !online
                        ? "#ef4444"
                        : env.attentionCount > 0
                          ? dark
                            ? "#facc15"
                            : "#b45309"
                          : env.workingCount > 0
                            ? "#14b8a6"
                            : textMuted,
                    }}
                  >
                    {statusLabel}
                  </span>
                </div>
              );
            })}
          </div>
        )}

        {visibleThreads.length === 0 ? (
          <div className="py-8 px-4 text-center text-[12px]" style={{ color: textMuted }}>
            {filter === "waiting"
              ? "Nothing waiting for input"
              : filter === "active"
                ? "No active threads"
                : filter === "cloud"
                  ? "No threads on your cloud VMs right now"
                  : "No recent threads"}
          </div>
        ) : (
          visibleThreads.map((t) => {
            const isWorking = t.status === "running";
            const isWaiting = t.pendingRequestCount > 0 || t.status === "waiting";
            const isFailed = t.status === "failed";
            const model = compactModelName(t.model);

            const metaParts = [
              t.projectTitle,
              t.branch,
              model,
              t.isRemote ? t.environmentLabel : null,
            ].filter(Boolean);

            return (
              <button
                key={`${t.environmentId}-${t.threadId}`}
                type="button"
                onClick={() => handleOpenThread(t)}
                className={cn(
                  "pressable group w-full text-left px-4 py-2.5 flex items-start gap-3 transition-colors cursor-pointer",
                  dark ? "hover:bg-white/[0.04]" : "hover:bg-black/[0.035]",
                )}
              >
                <span
                  className="mt-[6px] h-1.5 w-1.5 rounded-full shrink-0"
                  style={{
                    backgroundColor: isWaiting
                      ? "#eab308"
                      : isWorking
                        ? "#22c55e"
                        : isFailed
                          ? "#ef4444"
                          : dark
                            ? "#3f3f46"
                            : "#d4d4d8",
                  }}
                />

                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="text-[13px] font-medium leading-snug truncate">
                      {truncateLabel(t.title, 44)}
                    </span>
                    <span
                      className="font-mono-num text-[11px] shrink-0"
                      style={{ color: isWaiting ? "#eab308" : textMuted }}
                    >
                      {isWorking
                        ? formatElapsed(t.startedAt ?? t.updatedAt, nowMs)
                        : formatRelativeTime(t.updatedAt, nowMs)}
                    </span>
                  </div>

                  <div
                    className="mt-0.5 flex items-center gap-1.5 text-[11.5px] truncate"
                    style={{ color: textSecondary }}
                  >
                    {isWaiting && (
                      <span
                        className="font-medium shrink-0"
                        style={{ color: dark ? "#facc15" : "#a16207" }}
                      >
                        {t.pendingRequestKind === "approval" ? "Needs approval" : "Needs input"}
                        {" · "}
                      </span>
                    )}
                    <span className="truncate" style={{ color: textMuted }}>
                      {metaParts.join(" · ")}
                    </span>
                  </div>
                </div>

                <ArrowUpRight
                  className="w-3.5 h-3.5 mt-1 opacity-0 group-hover:opacity-60 transition-opacity shrink-0"
                  strokeWidth={1.6}
                />
              </button>
            );
          })
        )}
      </div>

      {/* Quiet Footer */}
      <div
        className="flex items-center justify-between px-4 py-2 text-[11.5px]"
        style={{ borderTop: `1px solid ${borderCol}`, color: textMuted }}
      >
        <div className="flex items-center gap-3">
          {!previewMode && (
            <>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  void setClickThroughLockedIpc(true);
                }}
                className="hover:underline cursor-pointer"
                style={{ color: textSecondary }}
              >
                Click-through
              </button>
              {onTogglePlacement && (
                <button
                  type="button"
                  onClick={onTogglePlacement}
                  className="hover:underline cursor-pointer"
                  style={{ color: textSecondary }}
                >
                  {settings.placementMode === "taskbar"
                    ? "Float"
                    : platform === "macos"
                      ? "Dock below menu bar"
                      : "Dock to taskbar"}
                </button>
              )}
            </>
          )}
        </div>

        <button
          type="button"
          onClick={() => {
            if (!previewMode) void openSettingsWindowIpc();
          }}
          className="hover:underline cursor-pointer"
          style={{ color: textSecondary }}
        >
          Settings
        </button>
      </div>
    </div>
  );
};

import React, { useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowUpRight,
  Cloud,
  Cpu,
  GitBranch,
  Lock,
  Monitor,
  PanelBottom,
  Settings,
  X,
} from "lucide-react";
import {
  openInT3Ipc,
  openSettingsWindowIpc,
  setClickThroughLockedIpc,
} from "@/lib/tauri";
import type { MonitorSettings, MonitorSnapshot, ThreadSummary } from "@/lib/types";
import { cn, compactModelName, formatElapsed, formatRelativeTime, truncateLabel } from "@/lib/utils";

interface ThreadPopoverProps {
  snapshot: MonitorSnapshot;
  settings: MonitorSettings;
  nowMs: number;
  expandUpward: boolean;
  onClose: () => void;
  onTogglePlacement?: () => void;
  previewMode?: boolean;
}

type FilterTab = "all" | "active" | "attention" | "cloud";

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
  const dark = settings.themeMode === "dark";

  const hasRemote = useMemo(
    () =>
      snapshot.threads.some((t) => t.isRemote) ||
      snapshot.environments.some((e) => e.kind !== "local"),
    [snapshot.environments, snapshot.threads],
  );

  const visibleThreads = useMemo(() => {
    const mainThreads = snapshot.threads.filter((t) => !t.isSubagentThread);
    if (filter === "active") {
      return mainThreads.filter((t) => t.status === "running" || t.status === "waiting");
    }
    if (filter === "attention") {
      return mainThreads.filter((t) => t.pendingRequestCount > 0 || t.status === "waiting");
    }
    if (filter === "cloud") {
      return mainThreads.filter((t) => t.isRemote);
    }
    return mainThreads.slice(0, 12);
  }, [filter, snapshot.threads]);

  const handleOpenThread = (t: ThreadSummary) => {
    if (previewMode) return;
    void openInT3Ipc(t.workspaceRoot, t.threadId);
  };

  return (
    <div
      className={cn(
        "w-[392px] max-w-[calc(100vw-16px)] rounded-2xl overflow-hidden shadow-2xl",
        expandUpward ? "popover-enter-up mb-2" : "popover-enter-down mt-2",
      )}
      style={{
        backgroundColor: dark ? "rgba(18, 17, 21, 0.95)" : "rgba(252, 250, 246, 0.97)",
        border: dark ? "1px solid rgba(255, 248, 238, 0.12)" : "1px solid rgba(28, 25, 23, 0.12)",
        backdropFilter: settings.backdropBlur ? "blur(20px)" : undefined,
        color: dark ? "#f5f2eb" : "#1c1917",
      }}
    >
      {/* Header */}
      <div
        className="flex items-center justify-between px-3.5 py-2.5"
        style={{
          borderBottom: dark
            ? "1px solid rgba(255, 248, 238, 0.07)"
            : "1px solid rgba(28, 25, 23, 0.08)",
        }}
      >
        <div className="flex items-center gap-2 min-w-0">
          <span
            className={cn(
              "h-2 w-2 rounded-full shrink-0",
              snapshot.serverOnline
                ? snapshot.attentionCount > 0
                  ? "bg-amber-400"
                  : "bg-emerald-400"
                : "bg-zinc-500",
            )}
          />
          <span className="font-display text-[13px] font-semibold tracking-tight">
            T3 Hearth
          </span>
          {snapshot.serverVersion && (
            <span
              className="font-mono-num text-[10px] px-1.5 py-0.5 rounded-md"
              style={{
                backgroundColor: dark ? "rgba(255,255,255,0.06)" : "rgba(15,23,42,0.06)",
                color: dark ? "rgba(255,255,255,0.6)" : "rgba(15,23,42,0.6)",
              }}
            >
              v{snapshot.serverVersion}
            </span>
          )}
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close thread drawer"
          className="pressable rounded-lg p-1 hover:bg-white/10"
        >
          <X className="w-3.5 h-3.5 opacity-65" />
        </button>
      </div>

      {/* Filter Bar + Environment Pills */}
      <div
        className="flex items-center justify-between gap-2 px-3.5 py-2"
        style={{
          borderBottom: dark
            ? "1px solid rgba(255,255,255,0.05)"
            : "1px solid rgba(15,23,42,0.06)",
        }}
      >
        <div className="flex items-center gap-1">
          {(
            [
              ["all", "All"],
              ["active", `Working (${snapshot.workingCount})`],
              ["attention", `Input (${snapshot.attentionCount})`],
              ...(hasRemote ? [["cloud", "Cloud"]] : []),
            ] as [FilterTab, string][]
          ).map(([key, label]) => {
            const active = filter === key;
            return (
              <button
                key={key}
                type="button"
                onClick={() => setFilter(key)}
                className={cn(
                  "pressable rounded-full px-2.5 py-0.5 text-[11px] font-medium transition-colors",
                  active
                    ? dark
                      ? "bg-white/14 text-white"
                      : "bg-slate-900 text-white"
                    : dark
                      ? "text-white/55 hover:text-white/85 hover:bg-white/6"
                      : "text-slate-600 hover:text-slate-900 hover:bg-slate-900/6",
                )}
              >
                {label}
              </button>
            );
          })}
        </div>
        <span
          className="font-mono-num text-[10px]"
          style={{ color: dark ? "rgba(255,255,255,0.48)" : "rgba(15,23,42,0.48)" }}
        >
          {snapshot.completedTodayCount} done today
        </span>
      </div>

      {/* Thread List */}
      <div className="max-h-[296px] overflow-y-auto px-2 py-1.5 space-y-1">
        {visibleThreads.length === 0 ? (
          <div className="py-8 text-center">
            <p
              className="text-[12px]"
              style={{ color: dark ? "rgba(255,255,255,0.5)" : "rgba(15,23,42,0.5)" }}
            >
              {filter === "attention"
                ? "No threads waiting for approval or input."
                : filter === "active"
                  ? "No threads actively running right now."
                  : "No recent T3 Code threads found."}
            </p>
          </div>
        ) : (
          visibleThreads.map((t) => {
            const isWorking = t.status === "running";
            const isWaiting = t.pendingRequestCount > 0 || t.status === "waiting";
            const isFailed = t.status === "failed";
            const model = compactModelName(t.model);

            return (
              <button
                key={`${t.environmentId}-${t.threadId}`}
                type="button"
                onClick={() => handleOpenThread(t)}
                className={cn(
                  "pressable group w-full text-left rounded-xl px-2.5 py-2 flex items-start gap-2.5 transition-colors",
                  dark ? "hover:bg-white/[0.06]" : "hover:bg-slate-900/[0.05]",
                )}
                style={{
                  backgroundColor: isWaiting
                    ? dark
                      ? "rgba(245, 158, 11, 0.10)"
                      : "rgba(245, 158, 11, 0.08)"
                    : undefined,
                }}
              >
                {/* Status dot */}
                <div className="relative mt-1.5 shrink-0">
                  {isWaiting && (
                    <span className="animate-hud-pulse absolute -inset-1 rounded-full bg-amber-400/50" />
                  )}
                  <span
                    className={cn(
                      "block h-2 w-2 rounded-full",
                      isWaiting
                        ? "bg-amber-400"
                        : isWorking
                          ? "bg-emerald-400"
                          : isFailed
                            ? "bg-rose-400"
                            : dark
                              ? "bg-white/25"
                              : "bg-slate-400",
                    )}
                  />
                </div>

                {/* Details */}
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[12.5px] font-medium truncate">
                      {truncateLabel(t.title, 44)}
                    </span>
                    <span
                      className="font-mono-num text-[11px] shrink-0"
                      style={{
                        color: isWorking
                          ? "#34d399"
                          : isWaiting
                            ? "#fbbf24"
                            : dark
                              ? "rgba(255,255,255,0.45)"
                              : "rgba(15,23,42,0.45)",
                      }}
                    >
                      {isWorking
                        ? formatElapsed(t.startedAt ?? t.updatedAt, nowMs)
                        : formatRelativeTime(t.updatedAt, nowMs)}
                    </span>
                  </div>

                  <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[10.5px]">
                    <span
                      className="px-1.5 py-0.2 rounded font-medium"
                      style={{
                        backgroundColor: dark
                          ? "rgba(255,255,255,0.07)"
                          : "rgba(15,23,42,0.07)",
                        color: dark ? "rgba(255,255,255,0.75)" : "rgba(15,23,42,0.75)",
                      }}
                    >
                      {t.projectTitle}
                    </span>

                    {t.isRemote && (
                      <span className="inline-flex items-center gap-1 px-1.5 py-0.2 rounded bg-sky-500/15 text-sky-400 font-medium">
                        <Cloud className="w-2.5 h-2.5" />
                        {truncateLabel(t.environmentLabel, 18)}
                      </span>
                    )}

                    {isWaiting && (
                      <span className="inline-flex items-center gap-1 px-1.5 py-0.2 rounded bg-amber-500/20 text-amber-300 font-medium">
                        <AlertTriangle className="w-2.5 h-2.5" />
                        {t.pendingRequestKind === "approval" ? "Approval" : "Input"}
                      </span>
                    )}

                    {t.activeSubagents > 0 && (
                      <span className="inline-flex items-center gap-1 px-1.5 py-0.2 rounded bg-indigo-500/20 text-indigo-300 font-mono-num">
                        <Cpu className="w-2.5 h-2.5" />
                        {t.activeSubagents} sub
                      </span>
                    )}

                    {t.branch && (
                      <span
                        className="inline-flex items-center gap-0.5 font-mono-num truncate max-w-[96px]"
                        style={{
                          color: dark ? "rgba(255,255,255,0.46)" : "rgba(15,23,42,0.5)",
                        }}
                      >
                        <GitBranch className="w-2.5 h-2.5 shrink-0" />
                        {t.branch}
                      </span>
                    )}

                    {model && (
                      <span
                        className="font-mono-num truncate max-w-[110px]"
                        style={{
                          color: dark ? "rgba(255,255,255,0.42)" : "rgba(15,23,42,0.46)",
                        }}
                      >
                        {model}
                      </span>
                    )}
                  </div>
                </div>

                <ArrowUpRight className="w-3.5 h-3.5 mt-1 opacity-0 group-hover:opacity-65 transition-opacity shrink-0" />
              </button>
            );
          })
        )}
      </div>

      {/* Footer Quick Controls */}
      <div
        className="flex items-center justify-between px-3 py-2 text-[11px]"
        style={{
          borderTop: dark
            ? "1px solid rgba(255,255,255,0.07)"
            : "1px solid rgba(15,23,42,0.08)",
          backgroundColor: dark ? "rgba(0,0,0,0.22)" : "rgba(15,23,42,0.03)",
        }}
      >
        <div className="flex items-center gap-1.5">
          {!previewMode && (
            <>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  void setClickThroughLockedIpc(true);
                }}
                className={cn(
                  "pressable inline-flex items-center gap-1 rounded-lg px-2 py-1 font-medium",
                  dark
                    ? "text-white/65 hover:text-white hover:bg-white/8"
                    : "text-slate-600 hover:text-slate-900 hover:bg-slate-900/6",
                )}
                title="Lock HUD as click-through (unlock via tray or Ctrl+Shift+L)"
              >
                <Lock className="w-3 h-3" />
                Lock
              </button>
              {onTogglePlacement && (
                <button
                  type="button"
                  onClick={onTogglePlacement}
                  className={cn(
                    "pressable inline-flex items-center gap-1 rounded-lg px-2 py-1 font-medium",
                    dark
                      ? "text-white/65 hover:text-white hover:bg-white/8"
                      : "text-slate-600 hover:text-slate-900 hover:bg-slate-900/6",
                  )}
                >
                  {settings.placementMode === "taskbar" ? (
                    <>
                      <Monitor className="w-3 h-3" />
                      Float
                    </>
                  ) : (
                    <>
                      <PanelBottom className="w-3 h-3" />
                      Taskbar
                    </>
                  )}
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
          className={cn(
            "pressable inline-flex items-center gap-1 rounded-lg px-2 py-1 font-medium",
            dark
              ? "text-white/75 hover:text-white hover:bg-white/8"
              : "text-slate-700 hover:text-slate-950 hover:bg-slate-900/6",
          )}
        >
          <Settings className="w-3 h-3" />
          Settings
        </button>
      </div>
    </div>
  );
};

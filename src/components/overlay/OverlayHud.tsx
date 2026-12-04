import React, { useEffect, useMemo, useState } from "react";
import { HudPill } from "./HudPill";
import { ActivitySparkline, ProgressBar, ProgressRing } from "./MicroGauges";
import { ThreadPopover } from "./ThreadPopover";
import type {
  AlertEvent,
  MonitorSettings,
  MonitorSnapshot,
  TaskbarMetrics,
  ThreadSummary,
} from "@/lib/types";
import { cn, formatElapsed, truncateLabel } from "@/lib/utils";

interface OverlayHudProps {
  snapshot: MonitorSnapshot;
  settings: MonitorSettings;
  taskbarMetrics?: TaskbarMetrics;
  recentAlert?: AlertEvent | null;
  popoverOpen: boolean;
  onPopoverOpenChange: (open: boolean) => void;
  onTogglePlacement?: () => void;
  previewMode?: boolean;
}

function getThreadDisplayLabel(thread: ThreadSummary): string {
  const title = thread.title.trim();
  const lower = title.toLowerCase();
  if (title.length > 0 && lower !== "new thread" && lower !== "untitled" && lower !== "untitled thread") {
    return title;
  }
  return thread.projectTitle || "Active thread";
}

export const OverlayHud: React.FC<OverlayHudProps> = ({
  snapshot,
  settings,
  taskbarMetrics,
  recentAlert,
  popoverOpen,
  onPopoverOpenChange,
  onTogglePlacement,
  previewMode = false,
}) => {
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [tickerIndex, setTickerIndex] = useState(0);
  const [tickerPaused, setTickerPaused] = useState(false);

  const activeThreads = useMemo(() => {
    const mainThreads = snapshot.threads.filter((t) => !t.isSubagentThread);
    return mainThreads.filter(
      (t) => t.pendingRequestCount > 0 || t.status === "waiting" || t.status === "running",
    );
  }, [snapshot.threads]);

  const waitingThreadCount = useMemo(
    () =>
      activeThreads.filter((t) => t.pendingRequestCount > 0 || t.status === "waiting").length,
    [activeThreads],
  );

  const hasRunning = activeThreads.length > 0 || popoverOpen;
  useEffect(() => {
    if (!hasRunning) return;
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, [hasRunning]);

  // Smoothly cycle through every active thread every 5 seconds when >1 thread is active
  useEffect(() => {
    if (activeThreads.length <= 1 || tickerPaused) return;
    const id = setInterval(() => {
      setTickerIndex((prev) => (prev + 1) % activeThreads.length);
    }, 5000);
    return () => clearInterval(id);
  }, [activeThreads.length, tickerPaused]);

  const safeTickerIdx =
    activeThreads.length > 0 ? tickerIndex % activeThreads.length : 0;
  const currentThread = activeThreads[safeTickerIdx] ?? null;

  const dark = settings.themeMode === "dark";
  const isTaskbar = settings.placementMode === "taskbar";
  const isEssential = settings.hudPreset === "essential";
  const autoFit = isTaskbar && settings.taskbarAutoFit;
  const availTaskbarWidth = taskbarMetrics?.availableWidth ?? 320;
  const tightTaskbar = autoFit && availTaskbarWidth < 360;

  const isHorizontal = isTaskbar || settings.orientation === "horizontal";
  const compact = isTaskbar || isEssential;
  const ultraCompact = isTaskbar && (isEssential || tightTaskbar);
  const isIdle =
    snapshot.serverOnline &&
    snapshot.workingCount === 0 &&
    snapshot.attentionCount === 0 &&
    activeThreads.length === 0;

  // Dynamic taskbar slimming: shrink down cleanly when idle or space-constrained
  const showWaitPill =
    settings.showAttentionPill &&
    (!(isEssential || tightTaskbar) || snapshot.attentionCount > 0);
  const showNowPill =
    settings.showTickerPill && !(autoFit && isIdle && !previewMode);
  const showActPill =
    settings.showSparklinePill &&
    !isEssential &&
    !tightTaskbar &&
    !(autoFit && isIdle && !previewMode);

  const expandUpward =
    isTaskbar ||
    settings.anchor === "bottomLeft" ||
    settings.anchor === "bottomCenter" ||
    settings.anchor === "bottomRight";

  const remoteEnvs = useMemo(
    () => snapshot.environments.filter((e) => e.kind !== "local"),
    [snapshot.environments],
  );
  const remoteWorking = remoteEnvs.reduce((acc, e) => acc + e.workingCount, 0);
  const remoteAttention = remoteEnvs.reduce((acc, e) => acc + e.attentionCount, 0);
  const remoteOnlineCount = remoteEnvs.filter(
    (e) => e.status === "online" || e.status === "reachable",
  ).length;
  const hasRemoteError = remoteEnvs.some(
    (e) => e.status === "error" || e.status === "offline",
  );
  const hasSshVms = remoteEnvs.some((e) => e.kind === "ssh_vm");

  const showVmPill =
    settings.showRemoteBadge &&
    remoteEnvs.length > 0 &&
    (!(autoFit && isIdle && !previewMode) ||
      remoteWorking > 0 ||
      remoteAttention > 0 ||
      remoteOnlineCount === 0);

  const outerBg = dark
    ? isTaskbar
      ? "rgba(22, 22, 25, 0.90)"
      : "rgba(22, 22, 25, 0.86)"
    : isTaskbar
      ? "rgba(248, 248, 250, 0.95)"
      : "rgba(248, 248, 250, 0.94)";

  const outerBorder = dark
    ? "1px solid rgba(255, 255, 255, 0.09)"
    : "1px solid rgba(12, 17, 29, 0.12)";

  const textPrimary = dark ? "#f4f4f5" : "#0c111d";
  const textMuted = dark ? "rgba(255, 255, 255, 0.54)" : "rgba(12, 17, 29, 0.52)";
  const trackColor = dark ? "rgba(255, 255, 255, 0.14)" : "rgba(12, 17, 29, 0.13)";
  const valueSize = ultraCompact
    ? Math.min(settings.valueFontSize, 11.5)
    : compact
      ? Math.min(settings.valueFontSize, 12)
      : settings.valueFontSize;

  const runningGreen = dark ? "#22c55e" : "#16a34a";
  const waitingAmber = dark ? "#eab308" : "#d97706";
  const waitingText = dark ? "#facc15" : "#b45309";
  const offlineRed = dark ? "#ef4444" : "#dc2626";

  const handlePillClick = () => {
    if (settings.clickThroughLocked && !previewMode) return;
    onPopoverOpenChange(!popoverOpen);
  };

  const alertHighlight = recentAlert?.kind === "failed" ? "rose" : "none";

  // Meaningful tooltips
  const runTooltip = !snapshot.serverOnline
    ? "T3 Code server is offline"
    : activeThreads.length === 0
      ? `Idle · ${snapshot.completedTodayCount} run(s) finished today · Click to view threads`
      : `${snapshot.workingCount} running${waitingThreadCount > 0 ? ` · ${waitingThreadCount} waiting on you` : ""} (each segment = 1 active thread) · Click to view`;

  const waitThreads = activeThreads.filter(
    (t) => t.pendingRequestCount > 0 || t.status === "waiting",
  );
  const waitTooltip =
    snapshot.attentionCount > 0
      ? `Waiting on you: ${waitThreads
          .map((t) => `${getThreadDisplayLabel(t)} (${t.pendingRequestKind ?? "input"})`)
          .join(", ")}`
      : "No pending approvals or questions";

  const vmStatusColor =
    remoteOnlineCount === 0
      ? offlineRed
      : remoteAttention > 0
        ? waitingAmber
        : remoteWorking > 0
          ? runningGreen
          : dark
            ? "rgba(34, 197, 94, 0.78)"
            : "rgba(22, 163, 74, 0.85)";

  const vmDisplayText =
    remoteOnlineCount === 0
      ? "Off"
      : remoteAttention > 0
        ? `${remoteAttention} wait`
        : remoteWorking > 0
          ? `${remoteWorking} run`
          : hasSshVms
            ? remoteOnlineCount > 1
              ? `${remoteOnlineCount} idle`
              : "Idle"
            : remoteOnlineCount > 1
              ? `${remoteOnlineCount} on`
              : "On";

  const vmTooltipLines = remoteEnvs.map((e) => {
    const conn =
      e.status === "online" || e.status === "reachable"
        ? "Connected"
        : e.status === "error"
          ? `Error${e.lastError ? `: ${e.lastError}` : ""}`
          : "Offline";
    if (e.kind === "ssh_vm") {
      return `${e.label}: ${conn} · ${e.workingCount} running${e.attentionCount > 0 ? `, ${e.attentionCount} waiting` : ""}`;
    }
    return `${e.label}: ${conn} (T3 Connect peer — add SSH in Sources to track live VM threads)`;
  });

  const capsuleShadow =
    settings.pillShadow && !isTaskbar
      ? dark
        ? "0 4px 12px rgba(0, 0, 0, 0.28), 0 1px 3px rgba(0, 0, 0, 0.18)"
        : "0 4px 12px rgba(12, 17, 29, 0.12), 0 1px 3px rgba(12, 17, 29, 0.08)"
      : "none";

  const tickerTextWidth = ultraCompact ? 116 : compact ? 136 : 168;
  const currentIsWaiting =
    currentThread != null &&
    (currentThread.pendingRequestCount > 0 || currentThread.status === "waiting");

  const hudCapsule = (
    <div
      className={cn(
        "flex w-fit select-none",
        isHorizontal ? "flex-row items-stretch" : "flex-col items-stretch",
      )}
      style={{
        gap: ultraCompact ? 3 : 4,
        padding: ultraCompact ? 2.5 : compact ? 3 : 4,
        borderRadius: isHorizontal ? 9999 : 12,
        backgroundColor: outerBg,
        border: outerBorder,
        backdropFilter:
          settings.backdropBlur && previewMode ? "blur(16px)" : undefined,
        color: textPrimary,
        boxShadow: capsuleShadow,
      }}
    >
      {/* RUN — Working Threads with Meaningful Per-Thread Segmented Gauge */}
      {settings.showWorkingPill && (
        <HudPill
          label="RUN"
          horizontal={isHorizontal}
          compact={compact}
          ultraCompact={ultraCompact}
          dark={dark}
          pillOpacity={settings.pillOpacity}
          labelFontSize={settings.labelFontSize}
          highlight={alertHighlight}
          onClick={handlePillClick}
          title={runTooltip}
        >
          {settings.gaugeStyle === "ring" && (
            <ProgressRing
              runningCount={snapshot.workingCount}
              waitingCount={waitingThreadCount}
              offline={!snapshot.serverOnline}
              size={ultraCompact ? 12 : compact ? 13 : 14}
              runningColor={runningGreen}
              waitingColor={waitingAmber}
              trackColor={trackColor}
            />
          )}
          {settings.gaugeStyle === "bar" && (
            <ProgressBar
              runningCount={snapshot.workingCount}
              waitingCount={waitingThreadCount}
              offline={!snapshot.serverOnline}
              width={ultraCompact ? 16 : compact ? 18 : 24}
              height={4}
              runningColor={runningGreen}
              waitingColor={waitingAmber}
              trackColor={trackColor}
            />
          )}
          {settings.gaugeStyle === "minimal" && (
            <span
              className="h-1.5 w-1.5 rounded-full shrink-0"
              style={{
                backgroundColor: !snapshot.serverOnline
                  ? offlineRed
                  : snapshot.workingCount > 0
                    ? runningGreen
                    : waitingThreadCount > 0
                      ? waitingAmber
                      : trackColor,
              }}
            />
          )}
          <span
            className="font-mono-num font-medium leading-none"
            style={{
              fontSize: valueSize,
              color: !snapshot.serverOnline
                ? offlineRed
                : snapshot.workingCount > 0
                  ? textPrimary
                  : textMuted,
            }}
          >
            {!snapshot.serverOnline
              ? "OFF"
              : autoFit && isIdle && !previewMode
                ? "Idle"
                : snapshot.workingCount}
          </span>
        </HudPill>
      )}

      {/* WAIT — Pending Approvals / User Input */}
      {showWaitPill && (
        <HudPill
          label="WAIT"
          horizontal={isHorizontal}
          compact={compact}
          ultraCompact={ultraCompact}
          dark={dark}
          pillOpacity={settings.pillOpacity}
          labelFontSize={settings.labelFontSize}
          highlight={snapshot.attentionCount > 0 ? "amber" : "none"}
          onClick={handlePillClick}
          title={waitTooltip}
        >
          <span
            className="h-1.5 w-1.5 rounded-full shrink-0"
            style={{
              backgroundColor:
                snapshot.attentionCount > 0
                  ? waitingAmber
                  : dark
                    ? "rgba(255, 255, 255, 0.2)"
                    : "rgba(12, 17, 29, 0.2)",
            }}
          />
          <span
            className="font-mono-num font-medium leading-none"
            style={{
              fontSize: valueSize,
              color: snapshot.attentionCount > 0 ? waitingText : textMuted,
            }}
          >
            {snapshot.attentionCount}
          </span>
        </HudPill>
      )}

      {/* NOW — Smooth 5s Rotating Active Thread Carousel */}
      {showNowPill && (
        <HudPill
          label={currentIsWaiting ? "INPUT" : "NOW"}
          horizontal={isHorizontal}
          compact={compact}
          ultraCompact={ultraCompact}
          dark={dark}
          pillOpacity={settings.pillOpacity}
          labelFontSize={settings.labelFontSize}
          highlight={currentIsWaiting ? "amber" : "none"}
          onClick={handlePillClick}
          onMouseEnter={() => setTickerPaused(true)}
          onMouseLeave={() => setTickerPaused(false)}
          title={
            currentThread
              ? `${currentThread.projectTitle} — ${currentThread.title}${
                  activeThreads.length > 1
                    ? ` (${safeTickerIdx + 1}/${activeThreads.length} active · rotates every 5s, hover to pause)`
                    : ""
                }`
              : "No active threads"
          }
        >
          {currentThread ? (
            <div
              className="flex items-center gap-1.5 overflow-hidden"
              style={{ width: isHorizontal ? tickerTextWidth : undefined }}
            >
              <div
                key={currentThread.threadId}
                className="ticker-swap flex items-center gap-1.5 min-w-0 flex-1"
              >
                <span
                  className="h-1.5 w-1.5 rounded-full shrink-0"
                  style={{
                    backgroundColor: currentIsWaiting ? waitingAmber : runningGreen,
                  }}
                />
                <span
                  className="font-body font-medium truncate flex-1 min-w-0"
                  style={{
                    fontSize: Math.max(10.5, valueSize - 1),
                    color: textPrimary,
                  }}
                >
                  {truncateLabel(
                    getThreadDisplayLabel(currentThread),
                    ultraCompact ? 15 : compact ? 18 : 22,
                  )}
                </span>
              </div>
              {activeThreads.length > 1 && (
                <span
                  className="font-mono-num shrink-0"
                  style={{
                    fontSize: Math.max(9.5, valueSize - 2.5),
                    color: textMuted,
                  }}
                >
                  {safeTickerIdx + 1}/{activeThreads.length}
                </span>
              )}
              <span
                className="font-mono-num shrink-0"
                style={{
                  fontSize: Math.max(9.5, valueSize - 2),
                  color: currentIsWaiting ? waitingText : textMuted,
                }}
              >
                {formatElapsed(currentThread.startedAt ?? currentThread.updatedAt, nowMs)}
              </span>
            </div>
          ) : (
            <span
              className="font-body"
              style={{ fontSize: Math.max(11, valueSize - 1), color: textMuted }}
            >
              Idle
            </span>
          )}
        </HudPill>
      )}

      {/* ACT — Live 2.5-Minute Agent Action Cadence + Actions/Min */}
      {showActPill && (
        <HudPill
          label="ACT"
          horizontal={isHorizontal}
          compact={compact}
          ultraCompact={ultraCompact}
          dark={dark}
          pillOpacity={settings.pillOpacity}
          labelFontSize={settings.labelFontSize}
          onClick={handlePillClick}
          title={`Activity: ${snapshot.eventsPerMinute} agent actions/min (tool calls, edits & turn updates over the last 2.5 min)`}
        >
          <ActivitySparkline
            series={snapshot.activitySeries}
            width={compact ? 36 : 46}
            height={compact ? 9 : 10}
            strokeColor={
              snapshot.eventsPerMinute > 0
                ? dark
                  ? "#f4f4f5"
                  : "#18181b"
                : textMuted
            }
          />
          {!compact && (
            <span
              className="font-mono-num leading-none"
              style={{
                fontSize: Math.max(10, valueSize - 2),
                color: snapshot.eventsPerMinute > 0 ? textPrimary : textMuted,
              }}
            >
              {snapshot.eventsPerMinute}/m
            </span>
          )}
        </HudPill>
      )}

      {/* VM — Meaningful Remote Environment Connection & Live Workload */}
      {showVmPill && (
        <HudPill
          label="VM"
          horizontal={isHorizontal}
          compact={compact}
          ultraCompact={ultraCompact}
          dark={dark}
          pillOpacity={settings.pillOpacity}
          labelFontSize={settings.labelFontSize}
          highlight={
            remoteAttention > 0
              ? "amber"
              : remoteOnlineCount === 0 && hasRemoteError
                ? "rose"
                : "none"
          }
          onClick={handlePillClick}
          title={vmTooltipLines.join("\n")}
        >
          <span
            className="h-1.5 w-1.5 rounded-full shrink-0"
            style={{ backgroundColor: vmStatusColor }}
          />
          <span
            className="font-mono-num font-medium leading-none"
            style={{
              fontSize: Math.max(10.5, valueSize - 1),
              color:
                remoteOnlineCount === 0
                  ? offlineRed
                  : remoteAttention > 0
                    ? waitingText
                    : remoteWorking > 0
                      ? textPrimary
                      : textMuted,
            }}
          >
            {vmDisplayText}
          </span>
        </HudPill>
      )}
    </div>
  );

  return (
    <div
      className={cn(
        "flex flex-col w-fit",
        expandUpward ? "items-end justify-end" : "items-start justify-start",
      )}
    >
      {popoverOpen && expandUpward && (
        <ThreadPopover
          snapshot={snapshot}
          settings={settings}
          nowMs={nowMs}
          expandUpward
          onClose={() => onPopoverOpenChange(false)}
          onTogglePlacement={onTogglePlacement}
          previewMode={previewMode}
        />
      )}

      {hudCapsule}

      {popoverOpen && !expandUpward && (
        <ThreadPopover
          snapshot={snapshot}
          settings={settings}
          nowMs={nowMs}
          expandUpward={false}
          onClose={() => onPopoverOpenChange(false)}
          onTogglePlacement={onTogglePlacement}
          previewMode={previewMode}
        />
      )}
    </div>
  );
};

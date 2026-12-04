import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { HudPill } from "./HudPill";
import { ActivitySparkline, ProgressBar, ProgressRing } from "./MicroGauges";
import { ThreadPopover } from "./ThreadPopover";
import {
  PILL_FONT_STACKS,
  type AlertEvent,
  type EnvironmentSummary,
  type MonitorSettings,
  type MonitorSnapshot,
  type TaskbarMetrics,
  type ThreadSummary,
} from "@/lib/types";
import { cn, formatElapsed } from "@/lib/utils";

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
  if (
    title.length > 0 &&
    lower !== "new thread" &&
    lower !== "untitled" &&
    lower !== "untitled thread"
  ) {
    return title;
  }
  return thread.projectTitle || "Active thread";
}

interface ScrollingTitleProps {
  text: string;
  enabled: boolean;
  fontSize: number;
  color: string;
  fontFamily: string;
}

const ScrollingTitle: React.FC<ScrollingTitleProps> = ({
  text,
  enabled,
  fontSize,
  color,
  fontFamily,
}) => {
  const wrapRef = useRef<HTMLDivElement>(null);
  const textRef = useRef<HTMLSpanElement>(null);
  const [overflowPx, setOverflowPx] = useState(0);

  useLayoutEffect(() => {
    if (!enabled) {
      setOverflowPx(0);
      return;
    }
    const wrap = wrapRef.current;
    const inner = textRef.current;
    if (!wrap || !inner) return;
    const diff = Math.ceil(inner.scrollWidth - wrap.clientWidth);
    setOverflowPx(diff > 3 ? diff + 6 : 0);
  }, [text, enabled, fontSize, fontFamily]);

  const shouldScroll = enabled && overflowPx > 0;
  const durationSec = Math.max(4.5, Math.min(14, overflowPx / 26 + 3));

  return (
    <div
      ref={wrapRef}
      className={cn(
        "title-marquee-wrap min-w-0 flex-1 overflow-hidden",
        !shouldScroll && "flex items-center",
      )}
    >
      <span
        ref={textRef}
        className={cn(
          "font-medium leading-tight",
          shouldScroll ? "title-marquee-active" : "block truncate",
        )}
        style={
          {
            fontSize,
            color,
            fontFamily,
            "--marquee-shift": `-${overflowPx}px`,
            "--marquee-duration": `${durationSec.toFixed(1)}s`,
          } as React.CSSProperties
        }
      >
        {text}
      </span>
    </div>
  );
};

interface VmDotVisual {
  color: string;
  pulsing: boolean;
  label: string;
  severity: "running" | "connected" | "warning" | "error";
}

function classifyVmDot(env: EnvironmentSummary): VmDotVisual {
  const status = env.status.toLowerCase();
  const errLower = (env.lastError ?? "").toLowerCase();
  const isConnIssue =
    status === "offline" ||
    status === "unreachable" ||
    status === "disconnected" ||
    errLower.includes("timed out") ||
    errLower.includes("timeout") ||
    errLower.includes("connection refused") ||
    errLower.includes("unreachable") ||
    errLower.includes("could not resolve");

  if (env.workingCount > 0) {
    return {
      color: "#14b8a6",
      pulsing: true,
      label: `${env.label} — Running ${env.workingCount} thread${env.workingCount === 1 ? "" : "s"}`,
      severity: "running",
    };
  }
  if (env.attentionCount > 0) {
    return {
      color: "#eab308",
      pulsing: false,
      label: `${env.label} — ${env.attentionCount} waiting for input`,
      severity: "warning",
    };
  }
  if (isConnIssue) {
    return {
      color: "#eab308",
      pulsing: false,
      label: `${env.label} — Connection issue${env.lastError ? `: ${env.lastError}` : " (offline)"}`,
      severity: "warning",
    };
  }
  if (status === "error") {
    return {
      color: "#ef4444",
      pulsing: false,
      label: `${env.label} — Error${env.lastError ? `: ${env.lastError}` : ""}`,
      severity: "error",
    };
  }
  return {
    color: "#22c55e",
    pulsing: false,
    label:
      env.kind === "ssh_vm"
        ? `${env.label} — Connected (idle)`
        : `${env.label} — Connected (T3 Connect peer)`,
    severity: "connected",
  };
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

  // Smoothly cycle through every active thread every 5s (7s if horizontal marquee scroll is on)
  const cycleMs = settings.scrollThreadTitle ? 7000 : 5000;
  useEffect(() => {
    if (activeThreads.length <= 1 || tickerPaused) return;
    const id = setInterval(() => {
      setTickerIndex((prev) => (prev + 1) % activeThreads.length);
    }, cycleMs);
    return () => clearInterval(id);
  }, [activeThreads.length, tickerPaused, cycleMs]);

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

  // Dynamic taskbar slimming: shrink cleanly when idle or space-constrained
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
  const vmDots = useMemo(() => remoteEnvs.map(classifyVmDot), [remoteEnvs]);
  const hasVmActivityOrIssue = vmDots.some((d) => d.severity !== "connected");

  const showVmPill =
    settings.showRemoteBadge &&
    remoteEnvs.length > 0 &&
    (!(autoFit && isIdle && !previewMode) || hasVmActivityOrIssue);

  const pillFontFamily =
    PILL_FONT_STACKS[settings.pillFont]?.family ?? PILL_FONT_STACKS.instrument.family;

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

  // Always honor the user's exact Label and Value size sliders in every preset
  const labelSize = settings.labelFontSize;
  const valueSize = settings.valueFontSize;

  const runningGreen = dark ? "#22c55e" : "#16a34a";
  const waitingAmber = dark ? "#eab308" : "#d97706";
  const waitingText = dark ? "#facc15" : "#b45309";
  const offlineRed = dark ? "#ef4444" : "#dc2626";

  const handlePillClick = () => {
    if (settings.clickThroughLocked && !previewMode) return;
    onPopoverOpenChange(!popoverOpen);
  };

  const alertHighlight = recentAlert?.kind === "failed" ? "rose" : "none";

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

  const capsuleShadow =
    settings.pillShadow && !isTaskbar
      ? dark
        ? "0 4px 12px rgba(0, 0, 0, 0.28), 0 1px 3px rgba(0, 0, 0, 0.18)"
        : "0 4px 12px rgba(12, 17, 29, 0.12), 0 1px 3px rgba(12, 17, 29, 0.08)"
      : "none";

  const tickerTextWidth = ultraCompact ? 124 : compact ? 148 : 178;
  const currentIsWaiting =
    currentThread != null &&
    (currentThread.pendingRequestCount > 0 || currentThread.status === "waiting");
  const currentTitle = currentThread ? getThreadDisplayLabel(currentThread) : "";

  const vmHighlight = vmDots.some((d) => d.severity === "error")
    ? "rose"
    : vmDots.some((d) => d.severity === "warning")
      ? "amber"
      : "none";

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
        fontFamily: pillFontFamily,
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
          labelFontSize={labelSize}
          fontFamily={pillFontFamily}
          highlight={alertHighlight}
          onClick={handlePillClick}
          title={runTooltip}
        >
          {settings.gaugeStyle === "ring" && (
            <ProgressRing
              runningCount={snapshot.workingCount}
              waitingCount={waitingThreadCount}
              offline={!snapshot.serverOnline}
              size={Math.max(12, Math.round(valueSize * 1.08))}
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
              width={ultraCompact ? 16 : compact ? 20 : 24}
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
            className="tabular-nums font-semibold leading-none"
            style={{
              fontSize: valueSize,
              fontFamily: pillFontFamily,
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
          labelFontSize={labelSize}
          fontFamily={pillFontFamily}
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
            className="tabular-nums font-semibold leading-none"
            style={{
              fontSize: valueSize,
              fontFamily: pillFontFamily,
              color: snapshot.attentionCount > 0 ? waitingText : textMuted,
            }}
          >
            {snapshot.attentionCount}
          </span>
        </HudPill>
      )}

      {/* NOW — Smooth Rotating Active Thread Carousel + Optional Marquee Scroll */}
      {showNowPill && (
        <HudPill
          label={currentIsWaiting ? "INPUT" : "NOW"}
          horizontal={isHorizontal}
          compact={compact}
          ultraCompact={ultraCompact}
          dark={dark}
          pillOpacity={settings.pillOpacity}
          labelFontSize={labelSize}
          fontFamily={pillFontFamily}
          highlight={currentIsWaiting ? "amber" : "none"}
          onClick={handlePillClick}
          onMouseEnter={() => setTickerPaused(true)}
          onMouseLeave={() => setTickerPaused(false)}
          title={
            currentThread
              ? `${currentThread.projectTitle} — ${currentThread.title}${
                  activeThreads.length > 1
                    ? ` (${safeTickerIdx + 1}/${activeThreads.length} active · hover to pause)`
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
                <ScrollingTitle
                  text={currentTitle}
                  enabled={settings.scrollThreadTitle}
                  fontSize={Math.max(10, valueSize - 1)}
                  color={textPrimary}
                  fontFamily={pillFontFamily}
                />
              </div>
              {activeThreads.length > 1 && (
                <span
                  className="tabular-nums shrink-0"
                  style={{
                    fontSize: Math.max(9.5, valueSize - 2),
                    fontFamily: pillFontFamily,
                    color: textMuted,
                  }}
                >
                  {safeTickerIdx + 1}/{activeThreads.length}
                </span>
              )}
              <span
                className="tabular-nums shrink-0"
                style={{
                  fontSize: Math.max(9.5, valueSize - 2),
                  fontFamily: pillFontFamily,
                  color: currentIsWaiting ? waitingText : textMuted,
                }}
              >
                {formatElapsed(currentThread.startedAt ?? currentThread.updatedAt, nowMs)}
              </span>
            </div>
          ) : (
            <span
              style={{
                fontSize: Math.max(10, valueSize - 1),
                fontFamily: pillFontFamily,
                color: textMuted,
              }}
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
          labelFontSize={labelSize}
          fontFamily={pillFontFamily}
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
              className="tabular-nums leading-none"
              style={{
                fontSize: Math.max(10, valueSize - 2),
                fontFamily: pillFontFamily,
                color: snapshot.eventsPerMinute > 0 ? textPrimary : textMuted,
              }}
            >
              {snapshot.eventsPerMinute}/m
            </span>
          )}
        </HudPill>
      )}

      {/* VM — Clean Dot-Per-VM Indicator (Green=Connected, Teal Pulse=Running, Yellow=Issue, Red=Error) */}
      {showVmPill && (
        <HudPill
          label="VM"
          horizontal={isHorizontal}
          compact={compact}
          ultraCompact={ultraCompact}
          dark={dark}
          pillOpacity={settings.pillOpacity}
          labelFontSize={labelSize}
          fontFamily={pillFontFamily}
          highlight={vmHighlight}
          onClick={handlePillClick}
          title={vmDots.map((d) => d.label).join("\n")}
        >
          <div className="flex items-center gap-1.5">
            {vmDots.map((dot, idx) => (
              <span
                key={remoteEnvs[idx]?.id ?? idx}
                title={dot.label}
                className={cn(
                  "h-[7px] w-[7px] rounded-full shrink-0",
                  dot.pulsing && "vm-dot-pulse",
                )}
                style={{ backgroundColor: dot.color }}
              />
            ))}
          </div>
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

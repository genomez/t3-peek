import React, { useEffect, useMemo, useState } from "react";
import { ChevronDown, ChevronUp, Cloud } from "lucide-react";
import { HudPill } from "./HudPill";
import { ActivitySparkline, ProgressBar, ProgressRing } from "./MicroGauges";
import { ThreadPopover } from "./ThreadPopover";
import type { AlertEvent, MonitorSettings, MonitorSnapshot } from "@/lib/types";
import { cn, formatElapsed, truncateLabel } from "@/lib/utils";

interface OverlayHudProps {
  snapshot: MonitorSnapshot;
  settings: MonitorSettings;
  recentAlert?: AlertEvent | null;
  popoverOpen: boolean;
  onPopoverOpenChange: (open: boolean) => void;
  onTogglePlacement?: () => void;
  previewMode?: boolean;
}

export const OverlayHud: React.FC<OverlayHudProps> = ({
  snapshot,
  settings,
  recentAlert,
  popoverOpen,
  onPopoverOpenChange,
  onTogglePlacement,
  previewMode = false,
}) => {
  const [nowMs, setNowMs] = useState(() => Date.now());

  const hasRunning = snapshot.workingCount > 0 || popoverOpen;
  useEffect(() => {
    if (!hasRunning) return;
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, [hasRunning]);

  const dark = settings.themeMode === "dark";
  const isTaskbar = settings.placementMode === "taskbar";
  const isHorizontal = isTaskbar || settings.orientation === "horizontal";
  const compact = isTaskbar;

  const expandUpward =
    isTaskbar ||
    settings.anchor === "bottomLeft" ||
    settings.anchor === "bottomCenter" ||
    settings.anchor === "bottomRight";

  const activeThreads = useMemo(() => {
    const mainThreads = snapshot.threads.filter((t) => !t.isSubagentThread);
    return mainThreads.filter(
      (t) => t.pendingRequestCount > 0 || t.status === "waiting" || t.status === "running",
    );
  }, [snapshot.threads]);

  const leadThread = activeThreads[0] ?? null;
  const extraActiveCount = Math.max(0, activeThreads.length - 1);

  const remoteEnvs = useMemo(
    () => snapshot.environments.filter((e) => e.kind !== "local"),
    [snapshot.environments],
  );
  const remoteWorking = remoteEnvs.reduce((acc, e) => acc + e.workingCount, 0);
  const remoteOnlineCount = remoteEnvs.filter(
    (e) => e.status === "online" || e.status === "reachable",
  ).length;

  // Warm charcoal dark glass / warm paper cream light glass
  const outerBg = dark
    ? isTaskbar
      ? "rgba(21, 20, 24, 0.88)"
      : "rgba(22, 21, 25, 0.78)"
    : isTaskbar
      ? "rgba(251, 249, 245, 0.90)"
      : "rgba(252, 250, 246, 0.82)";

  const outerBorder = dark
    ? "1px solid rgba(255, 248, 238, 0.11)"
    : "1px solid rgba(28, 25, 23, 0.11)";

  const textPrimary = dark ? "#f5f2eb" : "#1c1917";
  const textMuted = dark ? "rgba(245, 242, 235, 0.60)" : "rgba(28, 25, 23, 0.54)";
  const trackColor = dark ? "rgba(255, 248, 238, 0.12)" : "rgba(28, 25, 23, 0.12)";
  const valueSize = compact ? Math.min(settings.valueFontSize, 12) : settings.valueFontSize;

  const handlePillClick = () => {
    if (settings.clickThroughLocked && !previewMode) return;
    onPopoverOpenChange(!popoverOpen);
  };

  const ringRatio = !snapshot.serverOnline
    ? 0
    : Math.min(1, snapshot.workingCount / Math.max(4, snapshot.workingCount));

  const subTotal = snapshot.subagentActiveCount + snapshot.workflowActiveCount;

  const alertHighlight =
    recentAlert?.kind === "failed"
      ? "rose"
      : recentAlert?.kind === "completed"
        ? "emerald"
        : "none";

  const runAccent = !snapshot.serverOnline
    ? "#71717a"
    : snapshot.workingCount > 0
      ? dark
        ? "#34d399"
        : "#059669"
      : "#78716c";

  const emberDotColor = !snapshot.serverOnline
    ? "#71717a"
    : snapshot.attentionCount > 0
      ? "#fbbf24"
      : snapshot.workingCount > 0
        ? "#34d399"
        : "#a8a29e";

  const hudCapsule = (
    <div
      className={cn(
        "flex w-fit select-none",
        isHorizontal ? "flex-row items-stretch" : "flex-col items-stretch",
      )}
      style={{
        gap: 4,
        padding: compact ? 3 : 4,
        borderRadius: isHorizontal ? 9999 : 14,
        backgroundColor: outerBg,
        border: outerBorder,
        backdropFilter: settings.backdropBlur ? "blur(18px)" : undefined,
        color: textPrimary,
        boxShadow: isTaskbar
          ? "0 2px 10px rgba(0, 0, 0, 0.24)"
          : dark
            ? "0 10px 30px rgba(0, 0, 0, 0.36)"
            : "0 8px 24px rgba(28, 25, 23, 0.14)",
      }}
    >
      {/* Cozy Hearth Ember leading indicator (horizontal only) */}
      {isHorizontal && (
        <button
          type="button"
          onClick={handlePillClick}
          title={
            snapshot.serverOnline
              ? `T3 Hearth · ${snapshot.workingCount} working, ${snapshot.attentionCount} waiting`
              : "T3 Hearth · T3 Code server offline"
          }
          className={cn(
            "pressable flex items-center justify-center rounded-full shrink-0",
            compact ? "w-[26px]" : "w-[30px]",
            !settings.clickThroughLocked || previewMode ? "cursor-pointer" : "cursor-default",
          )}
          style={{
            backgroundColor: dark
              ? `rgba(0, 0, 0, ${settings.pillOpacity.toFixed(2)})`
              : `rgba(255, 255, 255, ${Math.min(0.92, settings.pillOpacity + 0.14).toFixed(2)})`,
            border: dark
              ? "1px solid rgba(255, 248, 238, 0.06)"
              : "1px solid rgba(28, 25, 23, 0.06)",
          }}
        >
          <span className="relative flex h-2 w-2 items-center justify-center">
            <span
              className={cn(
                "block h-2 w-2 rounded-full",
                (snapshot.workingCount > 0 || snapshot.attentionCount > 0) &&
                  "animate-ember-breathe",
              )}
              style={{
                backgroundColor: emberDotColor,
                boxShadow:
                  snapshot.workingCount > 0 || snapshot.attentionCount > 0
                    ? `0 0 8px ${emberDotColor}`
                    : undefined,
              }}
            />
          </span>
        </button>
      )}

      {/* 1. RUN — Working Threads */}
      {settings.showWorkingPill && (
        <HudPill
          label="RUN"
          horizontal={isHorizontal}
          compact={compact}
          dark={dark}
          pillOpacity={settings.pillOpacity}
          labelFontSize={settings.labelFontSize}
          highlight={alertHighlight}
          onClick={handlePillClick}
          title={
            snapshot.serverOnline
              ? `${snapshot.workingCount} working thread(s) · T3 Server online`
              : "T3 Code server appears offline"
          }
        >
          {settings.gaugeStyle === "ring" && (
            <ProgressRing
              ratio={snapshot.workingCount > 0 ? Math.max(0.28, ringRatio) : 0}
              size={compact ? 14 : 15}
              strokeColor={runAccent}
              trackColor={trackColor}
            />
          )}
          {settings.gaugeStyle === "bar" && (
            <ProgressBar
              ratio={snapshot.workingCount > 0 ? Math.max(0.28, ringRatio) : 0}
              width={compact ? 18 : 22}
              height={4.5}
              fillColor={runAccent}
              trackColor={trackColor}
            />
          )}
          <span
            className="font-mono-num font-semibold leading-none"
            style={{
              fontSize: valueSize,
              color: !snapshot.serverOnline
                ? textMuted
                : snapshot.workingCount > 0
                  ? dark
                    ? "#4ade80"
                    : "#15803d"
                  : textPrimary,
            }}
          >
            {snapshot.serverOnline ? snapshot.workingCount : "OFF"}
          </span>
        </HudPill>
      )}

      {/* 2. ATTN — Needs Approval / Input */}
      {settings.showAttentionPill && (
        <HudPill
          label="ATTN"
          horizontal={isHorizontal}
          compact={compact}
          dark={dark}
          pillOpacity={settings.pillOpacity}
          labelFontSize={settings.labelFontSize}
          highlight={snapshot.attentionCount > 0 ? "amber" : "none"}
          onClick={handlePillClick}
          title={`${snapshot.attentionCount} thread(s) waiting for approval or user input`}
        >
          <span className="relative flex h-2 w-2 shrink-0">
            {snapshot.attentionCount > 0 && (
              <span className="animate-hud-pulse absolute inset-0 rounded-full bg-amber-400" />
            )}
            <span
              className="relative inline-flex h-2 w-2 rounded-full"
              style={{
                backgroundColor:
                  snapshot.attentionCount > 0
                    ? "#f59e0b"
                    : dark
                      ? "rgba(245, 242, 235, 0.22)"
                      : "rgba(28, 25, 23, 0.22)",
              }}
            />
          </span>
          <span
            className="font-mono-num font-semibold leading-none"
            style={{
              fontSize: valueSize,
              color:
                snapshot.attentionCount > 0
                  ? dark
                    ? "#fbbf24"
                    : "#b45309"
                  : textMuted,
            }}
          >
            {snapshot.attentionCount}
          </span>
        </HudPill>
      )}

      {/* 3. SUB — Subagents & Workflows */}
      {settings.showSubagentsPill && (
        <HudPill
          label="SUB"
          horizontal={isHorizontal}
          compact={compact}
          dark={dark}
          pillOpacity={settings.pillOpacity}
          labelFontSize={settings.labelFontSize}
          onClick={handlePillClick}
          title={`${snapshot.subagentActiveCount} active subagent(s), ${snapshot.workflowActiveCount} active workflow(s)`}
        >
          <span
            className="font-mono-num font-semibold leading-none"
            style={{
              fontSize: valueSize,
              color: subTotal > 0 ? (dark ? "#38bdf8" : "#0369a1") : textMuted,
            }}
          >
            {snapshot.subagentActiveCount}
          </span>
          {snapshot.workflowActiveCount > 0 && (
            <span
              className="font-mono-num text-[10px] leading-none px-1 py-0.5 rounded"
              style={{
                backgroundColor: dark ? "rgba(56, 189, 248, 0.18)" : "rgba(2, 132, 199, 0.14)",
                color: dark ? "#7dd3fc" : "#0369a1",
              }}
            >
              +{snapshot.workflowActiveCount}w
            </span>
          )}
        </HudPill>
      )}

      {/* 4. ACTIVE — Live Thread Ticker */}
      {settings.showTickerPill && (
        <HudPill
          label={leadThread?.pendingRequestCount ? "INPUT" : "ACTIVE"}
          horizontal={isHorizontal}
          compact={compact}
          dark={dark}
          pillOpacity={settings.pillOpacity}
          labelFontSize={settings.labelFontSize}
          highlight={leadThread?.pendingRequestCount ? "amber" : "none"}
          onClick={handlePillClick}
          title={leadThread ? `${leadThread.projectTitle}: ${leadThread.title}` : "Quiet — no active threads"}
        >
          {leadThread ? (
            <div className="flex items-center gap-2 max-w-[260px]">
              {leadThread.isRemote && (
                <Cloud className="w-3 h-3 text-sky-400 shrink-0" />
              )}
              {!compact && leadThread.projectTitle && (
                <span
                  className="font-mono-num text-[10px] leading-none px-1.5 py-0.5 rounded shrink-0"
                  style={{
                    backgroundColor: dark
                      ? "rgba(255, 248, 238, 0.08)"
                      : "rgba(28, 25, 23, 0.08)",
                    color: dark ? "rgba(245, 242, 235, 0.72)" : "rgba(28, 25, 23, 0.72)",
                  }}
                >
                  {truncateLabel(leadThread.projectTitle, 14)}
                </span>
              )}
              <span
                className="font-body font-medium truncate"
                style={{ fontSize: Math.max(11, valueSize - 1), color: textPrimary }}
              >
                {truncateLabel(
                  compact ? leadThread.projectTitle || leadThread.title : leadThread.title,
                  compact ? 18 : 24,
                )}
              </span>
              {extraActiveCount > 0 && (
                <span
                  className="font-mono-num text-[10px] leading-none px-1.5 py-0.5 rounded-full shrink-0"
                  style={{
                    backgroundColor: dark
                      ? "rgba(52, 211, 153, 0.16)"
                      : "rgba(5, 150, 105, 0.14)",
                    color: dark ? "#6ee7b7" : "#047857",
                  }}
                >
                  +{extraActiveCount}
                </span>
              )}
              <span
                className="font-mono-num shrink-0"
                style={{
                  fontSize: Math.max(10, valueSize - 2),
                  color: leadThread.pendingRequestCount
                    ? dark
                      ? "#fbbf24"
                      : "#b45309"
                    : dark
                      ? "#34d399"
                      : "#15803d",
                }}
              >
                {formatElapsed(leadThread.startedAt ?? leadThread.updatedAt, nowMs)}
              </span>
            </div>
          ) : (
            <span
              className="font-body"
              style={{ fontSize: Math.max(11, valueSize - 1), color: textMuted }}
            >
              Quiet
            </span>
          )}
        </HudPill>
      )}

      {/* 5. ACT — Cleanmeter-style Faded-Edge Activity Waveform */}
      {settings.showSparklinePill && (
        <HudPill
          label="ACT"
          horizontal={isHorizontal}
          compact={compact}
          dark={dark}
          pillOpacity={settings.pillOpacity}
          labelFontSize={settings.labelFontSize}
          onClick={handlePillClick}
          title={`${snapshot.eventsPerMinute} tool/turn updates in the last 60s`}
        >
          <ActivitySparkline
            series={snapshot.activitySeries}
            width={compact ? 42 : 56}
            height={compact ? 11 : 13}
            strokeColor={dark ? "#f5f2eb" : "#1c1917"}
          />
          <span
            className="font-mono-num font-medium leading-none"
            style={{ fontSize: Math.max(10, valueSize - 2), color: textMuted }}
          >
            {snapshot.eventsPerMinute}/m
          </span>
        </HudPill>
      )}

      {/* Optional Remote / Cloud VM indicator pill */}
      {settings.showRemoteBadge && remoteEnvs.length > 0 && (
        <HudPill
          label="VM"
          horizontal={isHorizontal}
          compact={compact}
          dark={dark}
          pillOpacity={settings.pillOpacity}
          labelFontSize={settings.labelFontSize}
          onClick={handlePillClick}
          title={`${remoteOnlineCount}/${remoteEnvs.length} cloud VM(s) reachable · ${remoteWorking} running`}
        >
          <Cloud
            className="w-3.5 h-3.5 shrink-0"
            style={{ color: remoteOnlineCount > 0 ? "#38bdf8" : textMuted }}
          />
          <span
            className="font-mono-num font-semibold leading-none"
            style={{
              fontSize: valueSize,
              color: remoteWorking > 0 ? "#38bdf8" : textMuted,
            }}
          >
            {remoteWorking > 0 ? remoteWorking : remoteOnlineCount}
          </span>
        </HudPill>
      )}

      {/* Expand/collapse chevron */}
      {!settings.clickThroughLocked && isHorizontal && (
        <button
          type="button"
          onClick={handlePillClick}
          aria-label={popoverOpen ? "Collapse threads" : "Expand threads"}
          className="pressable flex items-center justify-center rounded-full px-1.5 cursor-pointer"
          style={{
            backgroundColor: dark
              ? `rgba(0,0,0,${Math.max(0.2, settings.pillOpacity - 0.1).toFixed(2)})`
              : `rgba(255,255,255,${Math.min(0.85, settings.pillOpacity + 0.08).toFixed(2)})`,
            color: textMuted,
          }}
        >
          {popoverOpen ? (
            expandUpward ? (
              <ChevronDown className="w-3.5 h-3.5" />
            ) : (
              <ChevronUp className="w-3.5 h-3.5" />
            )
          ) : expandUpward ? (
            <ChevronUp className="w-3.5 h-3.5" />
          ) : (
            <ChevronDown className="w-3.5 h-3.5" />
          )}
        </button>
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

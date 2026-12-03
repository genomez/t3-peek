import React, { useEffect, useMemo, useState } from "react";
import { Cloud, ChevronDown, ChevronUp } from "lucide-react";
import { HudPill } from "./HudPill";
import { ActivitySparkline, ProgressRing } from "./MicroGauges";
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

  // Tick every second only when an active run is shown in ticker or popover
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

  const leadThread = useMemo(() => {
    const mainThreads = snapshot.threads.filter((t) => !t.isSubagentThread);
    return (
      mainThreads.find((t) => t.pendingRequestCount > 0 || t.status === "waiting") ??
      mainThreads.find((t) => t.status === "running") ??
      null
    );
  }, [snapshot.threads]);

  const remoteEnvs = useMemo(
    () => snapshot.environments.filter((e) => e.kind !== "local"),
    [snapshot.environments],
  );
  const remoteWorking = remoteEnvs.reduce((acc, e) => acc + e.workingCount, 0);
  const remoteOnlineCount = remoteEnvs.filter(
    (e) => e.status === "online" || e.status === "reachable",
  ).length;

  const outerBg = dark
    ? isTaskbar
      ? "rgba(22, 24, 29, 0.86)"
      : "rgba(24, 25, 30, 0.76)"
    : isTaskbar
      ? "rgba(246, 248, 251, 0.88)"
      : "rgba(255, 255, 255, 0.78)";

  const outerBorder = dark
    ? "1px solid rgba(255, 255, 255, 0.10)"
    : "1px solid rgba(15, 23, 42, 0.10)";

  const textPrimary = dark ? "#f8fafc" : "#0f172a";
  const textMuted = dark ? "rgba(255,255,255,0.62)" : "rgba(15,23,42,0.56)";
  const trackColor = dark ? "rgba(255,255,255,0.12)" : "rgba(15,23,42,0.12)";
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
        backdropFilter: settings.backdropBlur ? "blur(16px)" : undefined,
        color: textPrimary,
        boxShadow: isTaskbar
          ? "0 2px 10px rgba(0,0,0,0.22)"
          : "0 8px 28px rgba(0,0,0,0.28)",
      }}
    >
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
          <ProgressRing
            ratio={snapshot.workingCount > 0 ? Math.max(0.28, ringRatio) : 0}
            size={compact ? 14 : 16}
            strokeColor={
              !snapshot.serverOnline
                ? "#71717a"
                : snapshot.workingCount > 0
                  ? "#22c55e"
                  : "#52525b"
            }
            trackColor={trackColor}
          />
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
                      ? "rgba(255,255,255,0.22)"
                      : "rgba(15,23,42,0.22)",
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
                backgroundColor: dark ? "rgba(129, 140, 248, 0.2)" : "rgba(79, 70, 229, 0.14)",
                color: dark ? "#a5b4fc" : "#4338ca",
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
          title={leadThread ? `${leadThread.projectTitle}: ${leadThread.title}` : "No active thread"}
        >
          {leadThread ? (
            <div className="flex items-center gap-2 max-w-[215px]">
              {leadThread.isRemote && (
                <span className="inline-flex items-center gap-0.5 text-[10px] font-medium text-sky-400 shrink-0">
                  <Cloud className="w-3 h-3" />
                </span>
              )}
              <span
                className="font-body font-medium truncate"
                style={{ fontSize: Math.max(11, valueSize - 1), color: textPrimary }}
              >
                {truncateLabel(leadThread.title, compact ? 22 : 28)}
              </span>
              <span
                className="font-mono-num shrink-0"
                style={{
                  fontSize: Math.max(10, valueSize - 2),
                  color: leadThread.pendingRequestCount
                    ? "#fbbf24"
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
              Idle
            </span>
          )}
        </HudPill>
      )}

      {/* 5. ACT — Live Activity Sparkline */}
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
            width={compact ? 44 : 58}
            height={compact ? 14 : 17}
            strokeColor={dark ? "#34d399" : "#059669"}
            fillColor={dark ? "rgba(52, 211, 153, 0.16)" : "rgba(5, 150, 105, 0.14)"}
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

      {/* Expand/collapse indicator when interactive */}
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

import React, { useEffect, useMemo, useState } from "react";
import { Cloud } from "lucide-react";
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

  const outerBg = dark
    ? isTaskbar
      ? "rgba(22, 22, 25, 0.84)"
      : "rgba(24, 24, 27, 0.74)"
    : isTaskbar
      ? "rgba(255, 255, 255, 0.86)"
      : "rgba(255, 255, 255, 0.78)";

  const outerBorder = dark
    ? "1px solid rgba(255, 255, 255, 0.08)"
    : "1px solid rgba(12, 17, 29, 0.08)";

  const textPrimary = dark ? "#f4f4f5" : "#0c111d";
  const textMuted = dark ? "rgba(255, 255, 255, 0.54)" : "rgba(12, 17, 29, 0.48)";
  const trackColor = dark ? "rgba(255, 255, 255, 0.12)" : "rgba(12, 17, 29, 0.12)";
  const valueSize = compact ? Math.min(settings.valueFontSize, 12) : settings.valueFontSize;

  const handlePillClick = () => {
    if (settings.clickThroughLocked && !previewMode) return;
    onPopoverOpenChange(!popoverOpen);
  };

  const ringRatio = !snapshot.serverOnline
    ? 0
    : Math.min(1, snapshot.workingCount / Math.max(4, snapshot.workingCount));

  const runColor = !snapshot.serverOnline
    ? textMuted
    : snapshot.workingCount > 0
      ? dark
        ? "#22c55e"
        : "#15803d"
      : textMuted;

  const alertHighlight = recentAlert?.kind === "failed" ? "rose" : "none";

  const hudCapsule = (
    <div
      className={cn(
        "flex w-fit select-none",
        isHorizontal ? "flex-row items-stretch" : "flex-col items-stretch",
      )}
      style={{
        gap: 4,
        padding: compact ? 3 : 4,
        borderRadius: isHorizontal ? 9999 : 12,
        backgroundColor: outerBg,
        border: outerBorder,
        backdropFilter: settings.backdropBlur ? "blur(16px)" : undefined,
        color: textPrimary,
        boxShadow: isTaskbar
          ? "0 1px 6px rgba(0, 0, 0, 0.18)"
          : dark
            ? "0 8px 24px rgba(0, 0, 0, 0.28)"
            : "0 6px 20px rgba(12, 17, 29, 0.10)",
      }}
    >
      {/* RUN — Working Threads */}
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
              ? `${snapshot.workingCount} working thread(s) · Click to view threads`
              : "T3 Code server offline"
          }
        >
          {settings.gaugeStyle === "ring" && (
            <ProgressRing
              ratio={snapshot.workingCount > 0 ? Math.max(0.28, ringRatio) : 0}
              size={compact ? 13 : 14}
              strokeColor={runColor}
              trackColor={trackColor}
            />
          )}
          {settings.gaugeStyle === "bar" && (
            <ProgressBar
              ratio={snapshot.workingCount > 0 ? Math.max(0.28, ringRatio) : 0}
              width={compact ? 18 : 22}
              height={4}
              fillColor={runColor}
              trackColor={trackColor}
            />
          )}
          <span
            className="font-mono-num font-medium leading-none"
            style={{
              fontSize: valueSize,
              color: !snapshot.serverOnline
                ? textMuted
                : snapshot.workingCount > 0
                  ? textPrimary
                  : textMuted,
            }}
          >
            {snapshot.serverOnline ? snapshot.workingCount : "OFF"}
          </span>
        </HudPill>
      )}

      {/* WAIT — Pending Approvals / User Input */}
      {settings.showAttentionPill && (
        <HudPill
          label="WAIT"
          horizontal={isHorizontal}
          compact={compact}
          dark={dark}
          pillOpacity={settings.pillOpacity}
          labelFontSize={settings.labelFontSize}
          highlight={snapshot.attentionCount > 0 ? "amber" : "none"}
          onClick={handlePillClick}
          title={`${snapshot.attentionCount} thread(s) waiting for approval or input`}
        >
          <span
            className="h-1.5 w-1.5 rounded-full shrink-0"
            style={{
              backgroundColor:
                snapshot.attentionCount > 0
                  ? "#eab308"
                  : dark
                    ? "rgba(255, 255, 255, 0.2)"
                    : "rgba(12, 17, 29, 0.2)",
            }}
          />
          <span
            className="font-mono-num font-medium leading-none"
            style={{
              fontSize: valueSize,
              color:
                snapshot.attentionCount > 0
                  ? dark
                    ? "#facc15"
                    : "#a16207"
                  : textMuted,
            }}
          >
            {snapshot.attentionCount}
          </span>
        </HudPill>
      )}

      {/* SUB — Subagents & Workflows */}
      {settings.showSubagentsPill && (
        <HudPill
          label="SUB"
          horizontal={isHorizontal}
          compact={compact}
          dark={dark}
          pillOpacity={settings.pillOpacity}
          labelFontSize={settings.labelFontSize}
          onClick={handlePillClick}
          title={`${snapshot.subagentActiveCount} active subagent(s), ${snapshot.workflowActiveCount} workflow(s)`}
        >
          <span
            className="font-mono-num font-medium leading-none"
            style={{
              fontSize: valueSize,
              color:
                snapshot.subagentActiveCount + snapshot.workflowActiveCount > 0
                  ? textPrimary
                  : textMuted,
            }}
          >
            {snapshot.subagentActiveCount + snapshot.workflowActiveCount}
          </span>
        </HudPill>
      )}

      {/* ACTIVE — Clean Single-Line Thread Ticker (no nested pill boxes) */}
      {settings.showTickerPill && (
        <HudPill
          label={leadThread?.pendingRequestCount ? "INPUT" : "NOW"}
          horizontal={isHorizontal}
          compact={compact}
          dark={dark}
          pillOpacity={settings.pillOpacity}
          labelFontSize={settings.labelFontSize}
          highlight={leadThread?.pendingRequestCount ? "amber" : "none"}
          onClick={handlePillClick}
          title={leadThread ? `${leadThread.projectTitle} — ${leadThread.title}` : "Idle"}
        >
          {leadThread ? (
            <div className="flex items-center gap-2 max-w-[208px]">
              <span
                className="font-body font-medium truncate"
                style={{ fontSize: Math.max(11, valueSize - 1), color: textPrimary }}
              >
                {truncateLabel(leadThread.projectTitle || leadThread.title, compact ? 16 : 20)}
              </span>
              {extraActiveCount > 0 && (
                <span
                  className="font-mono-num shrink-0"
                  style={{ fontSize: Math.max(10, valueSize - 2), color: textMuted }}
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
                      ? "#facc15"
                      : "#a16207"
                    : textMuted,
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

      {/* ACT — Pure Cleanmeter Faded-Edge Waveform */}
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
            width={compact ? 42 : 52}
            height={compact ? 9 : 10}
            strokeColor={dark ? "#f4f4f5" : "#0c111d"}
          />
        </HudPill>
      )}

      {/* VM — Remote Cloud Environments */}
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
            className="w-3 h-3 shrink-0"
            strokeWidth={1.6}
            style={{ color: remoteOnlineCount > 0 ? textPrimary : textMuted }}
          />
          <span
            className="font-mono-num font-medium leading-none"
            style={{
              fontSize: valueSize,
              color: remoteWorking > 0 ? textPrimary : textMuted,
            }}
          >
            {remoteWorking > 0 ? remoteWorking : remoteOnlineCount}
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

import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { HudRow } from "./HudRow";
import { HudPill } from "./HudPill";
import { OverlayDragHandle } from "./OverlayDragHandle";
import { useOverlayDrag } from "./useOverlayDrag";
import { ActivitySparkline, LimitBar, LimitRing, ProgressBar, ProgressRing } from "./MicroGauges";
import { rotationOrder, threadKey } from "@/lib/titleRotation";
import { ThreadPopover, type PopoverTab } from "./ThreadPopover";
import {
  PILL_FONT_STACKS,
  type AlertEvent,
  type EnvironmentSummary,
  type MonitorSettings,
  type MonitorSnapshot,
  type ProviderLimitSummary,
  type ScreenAnchor,
  type TaskbarMetrics,
  type ThreadSummary,
} from "@/lib/types";
import {
  cn,
  computeLimitsRevealLingerMs,
  dockQuotaLabel,
  formatElapsed,
  formatProviderRateLimit,
  quotaPace,
  formatQuotaPercent,
  formatQuotaWindow,
  providerQuotaPercent,
} from "@/lib/utils";
import { isTauriRuntime } from "@/lib/tauri";

interface OverlayHudProps {
  snapshot: MonitorSnapshot;
  settings: MonitorSettings;
  anchor?: ScreenAnchor;
  taskbarMetrics?: TaskbarMetrics;
  platform?: string;
  recentAlert?: AlertEvent | null;
  popoverOpen: boolean;
  onPopoverOpenChange: (open: boolean) => void;
  onTogglePlacement?: () => void;
  onLimitsMorphStateChange?: (state: { active: boolean; headroomPx: number }) => void;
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
  onAdvance?: () => void;
  reserveTitles?: string[];
  text: string;
  enabled: boolean;
  fontSize: number;
  color: string;
  fontFamily: string;
}

const ScrollingTitle: React.FC<ScrollingTitleProps> = ({
  text,
  onAdvance,
  reserveTitles,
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
    const measureOverflow = () => {
      const diff = Math.ceil((textRef.current?.scrollWidth ?? 0) - wrap.clientWidth);
      setOverflowPx(diff > 3 ? diff + 6 : 0);
    };
    measureOverflow();
    const observer = new ResizeObserver(measureOverflow);
    observer.observe(wrap);
    document.fonts.addEventListener("loadingdone", measureOverflow);
    return () => {
      observer.disconnect();
      document.fonts.removeEventListener("loadingdone", measureOverflow);
    };
  }, [text, enabled, fontSize, fontFamily]);

  const shouldScroll = enabled && overflowPx > 0;
  const durationSec = onAdvance
    ? overflowPx / 26
    : Math.max(4.5, Math.min(14, overflowPx / 26 + 3));

  return (
    <div
      ref={wrapRef}
      className="title-marquee-wrap min-w-0 flex-1 overflow-hidden grid grid-cols-[minmax(0,1fr)] items-center"
    >
      <span
        ref={textRef}
        key={onAdvance ? overflowPx : undefined}
        onAnimationEnd={(event) => {
          if (event.animationName === "title-hold") onAdvance?.();
        }}
        className={cn(
          "col-start-1 row-start-1 font-medium leading-none py-[1px]",
          onAdvance && "title-cycle",
          shouldScroll ? "title-marquee-active" : "block min-w-0 truncate",
        )}
        style={
          {
            fontSize,
            color,
            fontFamily,
            "--marquee-shift": `-${overflowPx}px`,
            "--marquee-duration": `${durationSec}s`,
          } as React.CSSProperties
        }
      >
        {text}
      </span>
      {reserveTitles?.map((title, i) => (
        <span key={`size-${i}`} aria-hidden
          className="col-start-1 row-start-1 invisible h-0 w-max font-medium"
          style={{ fontSize, fontFamily }}>
          {title}
        </span>
      ))}
    </div>
  );
};

interface QuotaValueMorphProps {
  providerId: string;
  title: string;
  cycleLabel?: string;
  onCycle?: React.MouseEventHandler<HTMLButtonElement>;
  label: string;
  percentText: string;
  showPercent: boolean;
  stableWidth: boolean;
  fontSize: number;
  fontFamily: string;
  labelColor: string;
  percentColor: string;
  onMeasureDelta?: (providerId: string, deltaPx: number) => void;
}

const QuotaValueMorph: React.FC<QuotaValueMorphProps> = ({
  providerId,
  title,
  cycleLabel,
  onCycle,
  label,
  percentText,
  showPercent,
  stableWidth,
  fontSize,
  fontFamily,
  labelColor,
  percentColor,
  onMeasureDelta,
}) => {
  const labelRef = useRef<HTMLSpanElement>(null);
  const percentRef = useRef<HTMLSpanElement>(null);
  const [widths, setWidths] = useState<{ labelW: number; percentW: number } | null>(null);

  useLayoutEffect(() => {
    if (stableWidth) return;
    const labelEl = labelRef.current;
    const percentEl = percentRef.current;
    if (!labelEl || !percentEl) return;
    const labelW = Math.ceil(labelEl.getBoundingClientRect().width);
    const percentW = Math.ceil(percentEl.getBoundingClientRect().width);
    if (labelW > 0 || percentW > 0) {
      setWidths((prev) =>
        prev && prev.labelW === labelW && prev.percentW === percentW
          ? prev
          : { labelW, percentW },
      );
      onMeasureDelta?.(providerId, Math.max(0, percentW - labelW));
    }
  }, [providerId, label, percentText, fontSize, fontFamily, onMeasureDelta, stableWidth]);

  const targetWidth = !stableWidth && widths ? (showPercent ? widths.percentW : widths.labelW) : undefined;
  const revealedAttr = showPercent ? "true" : "false";

  const value = (
    <span
      className="quota-morph-slot tabular-nums leading-none text-left"
      data-revealed={revealedAttr}
      data-stable={stableWidth || undefined}
      style={{
        fontSize,
        fontFamily,
        width: targetWidth !== undefined ? `${targetWidth}px` : undefined,
      }}
    >
      <span
        ref={labelRef}
        data-role="label"
        data-revealed={revealedAttr}
        className="quota-morph-layer max-w-[7ch] truncate"
        style={{ color: labelColor }}
      >
        {label}
      </span>
      <span
        ref={percentRef}
        data-role="percent"
        data-revealed={revealedAttr}
        className="quota-morph-layer whitespace-nowrap"
        style={{ color: percentColor }}
      >
        {percentText}
      </span>
    </span>
  );

  return onCycle ? (
    <button
      type="button"
      className="pressable inline-flex items-center pl-1 cursor-pointer"
      title={title}
      aria-label={cycleLabel}
      onClick={onCycle}
    >
      {value}
    </button>
  ) : (
    <span className="inline-flex items-center pl-1" title={title}>{value}</span>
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
  const isOfflineOrUnreachable =
    status === "offline" ||
    status === "unreachable" ||
    status === "disconnected" ||
    status === "error" ||
    errLower.includes("connection refused") ||
    errLower.includes("unreachable") ||
    errLower.includes("could not resolve");
  const isTransientWarning =
    !isOfflineOrUnreachable &&
    (errLower.includes("timed out") || errLower.includes("timeout"));

  if (env.attentionCount > 0) {
    return {
      color: "#eab308",
      pulsing: false,
      label: `${env.label} — ${env.attentionCount} waiting for input`,
      severity: "warning",
    };
  }
  if (env.workingCount > 0) {
    return {
      color: "#14b8a6",
      pulsing: true,
      label: `${env.label} — Running ${env.workingCount} thread${env.workingCount === 1 ? "" : "s"}`,
      severity: "running",
    };
  }
  if (isOfflineOrUnreachable) {
    const isErr = status === "error";
    return {
      color: "#ef4444",
      pulsing: false,
      label: isErr
        ? `${env.label} — Error${env.lastError ? `: ${env.lastError}` : ""}`
        : `${env.label} — Offline${env.lastError ? `: ${env.lastError}` : ""}`,
      severity: "error",
    };
  }
  if (isTransientWarning) {
    return {
      color: "#eab308",
      pulsing: false,
      label: `${env.label} — Slow/timed out${env.lastError ? `: ${env.lastError}` : ""}`,
      severity: "warning",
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

function getLimitRingColor(provider: ProviderLimitSummary, usedPercent: number): string {
  if (usedPercent >= 90) return "#ef4444";
  if (usedPercent >= 70) return "#eab308";
  return provider.accentColor || "#38bdf8";
}

export const OverlayHud: React.FC<OverlayHudProps> = ({
  snapshot,
  settings,
  anchor = settings.anchor,
  taskbarMetrics,
  platform = "windows",
  recentAlert,
  popoverOpen,
  onPopoverOpenChange,
  onTogglePlacement,
  onLimitsMorphStateChange,
  previewMode = false,
}) => {
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [order, setOrder] = useState<string[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [limitWindowIds, setLimitWindowIds] = useState<Record<string, string>>({});
  const [limitsRevealActive, setLimitsRevealActive] = useState(false);
  const [popoverTab, setPopoverTab] = useState<PopoverTab | "more">("all");
  const limitsZoneRef = useRef<HTMLDivElement>(null);
  const limitsHideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const limitExpandDeltasRef = useRef<Map<string, number>>(new Map());
  const morphReportRef = useRef<() => void>(() => {});
  const limitsIntentRef = useRef({
    engaged: false,
    enteredAt: 0,
    directHover: false,
    clicked: false,
  });
  const effectiveGaugeStyle = settings.gaugeStyle === "bar" ? "bar" : "ring";

  const handleMeasureLimitDelta = useRef((providerId: string, deltaPx: number) => {
    if (limitExpandDeltasRef.current.get(providerId) === deltaPx) return;
    limitExpandDeltasRef.current.set(providerId, deltaPx);
    morphReportRef.current();
  }).current;

  useEffect(() => {
    return () => {
      if (limitsHideTimerRef.current) {
        clearTimeout(limitsHideTimerRef.current);
      }
    };
  }, []);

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
  const paceEnabled = settings.showQuotaPace && settings.showProviderLimits && effectiveGaugeStyle === "ring";
  useEffect(() => {
    if (!hasRunning && !paceEnabled) return;
    const refresh = () => setNowMs(Date.now());
    const initial = setTimeout(refresh, 0);
    const id = setInterval(refresh, hasRunning ? 1000 : 15000);
    return () => {
      clearTimeout(initial);
      clearInterval(id);
    };
  }, [hasRunning, paceEnabled]);

  const byKey = new Map(activeThreads.map(t => [threadKey(t), t]));
  const nextOrder = rotationOrder(order, [...byKey.keys()]);
  if (nextOrder !== order) setOrder(nextOrder);
  const safeTickerIdx = Math.max(0, nextOrder.indexOf(selected ?? ""));
  const currentKey = nextOrder[safeTickerIdx] ?? null;
  if (currentKey !== selected) setSelected(currentKey);
  const currentThread = currentKey ? byKey.get(currentKey) : null;

  const dark = settings.themeMode === "dark";
  const isTaskbar = settings.placementMode === "taskbar";
  const isEssential = settings.hudPreset === "essential";
  const autoFit = isTaskbar && settings.taskbarAutoFit;
  useEffect(() => {
    if (!autoFit && popoverOpen && popoverTab === "more") onPopoverOpenChange(false);
  }, [autoFit, popoverOpen, popoverTab, onPopoverOpenChange]);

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

  const keepIdle = isTaskbar && settings.taskbarKeepVisibleWhenIdle && isIdle && !previewMode;
  const collapseMetrics = autoFit && isIdle && !previewMode && !keepIdle;

  const showWaitPill = settings.showAttentionPill ||
    (autoFit && snapshot.attentionCount > 0 && !settings.showWorkingPill);
  const showNowPill =
    settings.showTickerPill && !(autoFit && isIdle && !previewMode);
  const showActPill =
    settings.showSparklinePill &&
    (!isEssential || autoFit) &&
    !collapseMetrics;

  const providerLimits = snapshot.providerLimits ?? [];
  const quotaMode = settings.providerQuotaMode;
  const quotaLabel = quotaMode === "remaining" ? "LEFT" : "USED";
  const showQuotaLabel = !isTaskbar || settings.showDockQuotaLabel;
  const showLimitsPill =
    settings.showProviderLimits &&
    providerLimits.length > 0 &&
    !collapseMetrics;

  const isMacDocked = isTaskbar && platform === "macos";
  const expandUpward =
    (isTaskbar && !isMacDocked) ||
    (!isTaskbar &&
      anchor.startsWith("bottom"));
  const alignRight =
    (isTaskbar && settings.taskbarSide === "leftOfTray") ||
    (!isTaskbar && anchor.endsWith("Right"));
  const alignCenter =
    !isTaskbar &&
    (anchor === "topCenter" || anchor === "bottomCenter");

  const remoteEnvs = useMemo(
    () => snapshot.environments.filter((e) => e.kind !== "local"),
    [snapshot.environments],
  );
  const vmDots = useMemo(() => remoteEnvs.map(classifyVmDot), [remoteEnvs]);
  const hasVmActivityOrIssue = vmDots.some((d) => d.severity !== "connected");

  const showVmPill =
    settings.showRemoteBadge &&
    remoteEnvs.length > 0 &&
    (!collapseMetrics || hasVmActivityOrIssue);
  const showIdleButton = keepIdle && !settings.showWorkingPill && !showWaitPill &&
    !showNowPill && !showActPill && !showLimitsPill && !showVmPill;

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

  const labelSize = settings.labelFontSize;
  const valueSize = settings.valueFontSize;

  const runningGreen = dark ? "#22c55e" : "#16a34a";
  const waitingAmber = dark ? "#eab308" : "#d97706";
  const waitingText = dark ? "#facc15" : "#b45309";
  const offlineRed = dark ? "#ef4444" : "#dc2626";

  const openPopoverTab = (tab: PopoverTab | "more") => {
    if (settings.clickThroughLocked && !previewMode) return;
    if (popoverOpen && popoverTab === tab) {
      onPopoverOpenChange(false);
    } else {
      setPopoverTab(tab);
      onPopoverOpenChange(true);
    }
  };

  const handlePillClick = () => openPopoverTab("all");

  const clearLimitsHideTimer = () => {
    if (limitsHideTimerRef.current) {
      clearTimeout(limitsHideTimerRef.current);
      limitsHideTimerRef.current = null;
    }
  };

  const engageLimitsReveal = (opts: { directHover?: boolean; clicked?: boolean } = {}) => {
    clearLimitsHideTimer();
    const intent = limitsIntentRef.current;
    if (!intent.engaged) {
      intent.engaged = true;
      intent.enteredAt = performance.now();
      intent.directHover = Boolean(opts.directHover);
      intent.clicked = Boolean(opts.clicked);
    } else {
      if (opts.directHover) intent.directHover = true;
      if (opts.clicked) intent.clicked = true;
    }
    setLimitsRevealActive(true);
  };

  const releaseLimitsReveal = () => {
    const intent = limitsIntentRef.current;
    if (!intent.engaged) return;
    const dwellMs = performance.now() - intent.enteredAt;
    const lingerMs = computeLimitsRevealLingerMs(dwellMs, {
      clicked: intent.clicked,
      directHover: intent.directHover,
    });
    intent.engaged = false;
    intent.directHover = false;
    intent.clicked = false;
    clearLimitsHideTimer();
    limitsHideTimerRef.current = setTimeout(() => {
      limitsHideTimerRef.current = null;
      setLimitsRevealActive(false);
    }, lingerMs);
  };

  const handleCapsuleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!showLimitsPill) return;
    const zone = limitsZoneRef.current;
    if (!zone || getComputedStyle(zone).visibility === "hidden") return;
    const rect = zone.getBoundingClientRect();
    const proximityPx = 24;
    const dx =
      e.clientX < rect.left
        ? rect.left - e.clientX
        : e.clientX > rect.right
          ? e.clientX - rect.right
          : 0;
    const dy =
      e.clientY < rect.top
        ? rect.top - e.clientY
        : e.clientY > rect.bottom
          ? e.clientY - rect.bottom
          : 0;
    if (dx <= proximityPx && dy <= proximityPx) {
      engageLimitsReveal({ directHover: dx === 0 && dy === 0 });
    } else if (limitsIntentRef.current.engaged) {
      releaseLimitsReveal();
    }
  };

  const handleCycleProviderWindow = (
    e: React.MouseEvent,
    providerId: string,
    nextWindowId: string,
  ) => {
    e.stopPropagation();
    engageLimitsReveal({ directHover: true, clicked: true });
    setLimitWindowIds((prev) => ({
      ...prev,
      [providerId]: nextWindowId,
    }));
  };

  // When WAIT is hidden, gently highlight RUN amber if any thread needs approval
  const runHighlight =
    recentAlert?.kind === "failed"
      ? "rose"
      : !showWaitPill && snapshot.attentionCount > 0
        ? "amber"
        : "none";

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

  const showDragHandle = !previewMode && !isTaskbar && isTauriRuntime();
  const dragDisabled = !showDragHandle || popoverOpen || settings.clickThroughLocked;
  const overlayDrag = useOverlayDrag({ disabled: dragDisabled });
  const capsuleAppearance = {
    borderRadius: isHorizontal ? 9999 : 12,
    backgroundColor: outerBg,
    border: outerBorder,
    boxShadow: capsuleShadow,
  };

  const tickerTextWidth = ultraCompact ? 124 : compact ? 148 : 178;
  const currentIsWaiting =
    currentThread != null &&
    (currentThread.pendingRequestCount > 0 || currentThread.status === "waiting");
  const rotating = nextOrder.length > 1;
  const stable = rotating && settings.stableTickerWidth;
  const currentTitle = currentThread ? getThreadDisplayLabel(currentThread) : "";

  // Only tint the VM pill amber when a remote VM actively needs user input;
  // offline VMs are already indicated by their individual red dot.
  const vmHighlight = remoteEnvs.some((e) => e.attentionCount > 0)
    ? "amber"
    : "none";

  const maxVisibleLimits = compact ? 4 : 5;
  const visibleProviderLimits = providerLimits.slice(0, maxVisibleLimits);
  const visibleProviderIdsKey = visibleProviderLimits.map((p) => p.id).join(",");

  useLayoutEffect(() => {
    const report = () => {
      if (!onLimitsMorphStateChange) return;
      if (!showLimitsPill || autoFit) {
        onLimitsMorphStateChange({ active: false, headroomPx: 0 });
        return;
      }
      let headroomPx = 0;
      for (const id of visibleProviderIdsKey.split(",")) {
        if (id) {
          headroomPx += limitExpandDeltasRef.current.get(id) ?? 0;
        }
      }
      onLimitsMorphStateChange({ active: limitsRevealActive, headroomPx });
    };
    morphReportRef.current = report;
    report();
  }, [autoFit, limitsRevealActive, showLimitsPill, visibleProviderIdsKey, onLimitsMorphStateChange]);

  const activeWindowIndex = (provider: ProviderLimitSummary) =>
    Math.max(0, provider.windows.findIndex((window) => window.id === limitWindowIds[provider.id]));
  const anyVisibleLimitExhausted = visibleProviderLimits.some((prov) => {
    const activeWin = prov.windows[activeWindowIndex(prov)];
    return Boolean(prov.rateLimitResetsAt) || (activeWin?.isExact && activeWin.usedPercent >= 100);
  });

  const hudPills = (
    <HudRow
      dock={autoFit ? {
        right: alignRight,
        upward: expandUpward,
        pending: snapshot.attentionCount > 0 || waitingThreadCount > 0,
        open: popoverOpen && popoverTab === "more",
        toggle: () => openPopoverTab("more"),
      } : undefined}
      onMouseMove={handleCapsuleMouseMove}
      onMouseLeave={releaseLimitsReveal}
      className={cn(
        "flex select-none",
        isHorizontal
          ? "w-fit flex-row items-stretch"
          : "min-w-[276px] max-w-[340px] flex-col items-stretch",
      )}
      style={{
        // OverlayApp reserves three pixels on each side of a docked capsule.
        maxWidth: autoFit ? availTaskbarWidth - 6 : undefined,
        gap: ultraCompact ? 3 : 4,
        padding: ultraCompact ? 2.5 : compact ? 3 : 4,
        ...(showDragHandle ? { border: "1px solid transparent" } : capsuleAppearance),
        backdropFilter:
          settings.backdropBlur && previewMode ? "blur(16px)" : undefined,
        color: textPrimary,
        fontFamily: pillFontFamily,
      }}
    >
      {showIdleButton && (
        <button
          type="button"
          key="idle"
          className="pressable h-6 min-w-10 rounded-full px-2 text-xs font-semibold"
          title="Peek · Open threads"
          onClick={handlePillClick}
        >
          Peek
        </button>
      )}
      {/* RUN — Working Threads with Meaningful Per-Thread Segmented Gauge */}
      {settings.showWorkingPill && (
        <HudPill
          key="run"
          label="RUN"
          horizontal={isHorizontal}
          compact={compact}
          ultraCompact={ultraCompact}
          dark={dark}
          pillOpacity={settings.pillOpacity}
          labelFontSize={labelSize}
          fontFamily={pillFontFamily}
          highlight={runHighlight}
          onClick={handlePillClick}
          title={runTooltip}
        >
          {effectiveGaugeStyle === "ring" ? (
            <ProgressRing
              runningCount={snapshot.workingCount}
              waitingCount={waitingThreadCount}
              offline={!snapshot.serverOnline}
              size={Math.max(12, Math.round(valueSize * 1.08))}
              runningColor={runningGreen}
              waitingColor={waitingAmber}
              trackColor={trackColor}
            />
          ) : (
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
          <span
            className="tabular-nums font-semibold leading-none"
            style={{
              fontSize: valueSize,
              fontFamily: pillFontFamily,
              color: !snapshot.serverOnline
                ? offlineRed
                : snapshot.workingCount > 0 || waitingThreadCount > 0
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

      {/* WAIT — Optional Pending Approvals / User Input (off by default) */}
      {showWaitPill && (
        <HudPill
          key="wait"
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

      {/* NOW — Smooth Rotating Active Thread Carousel + Optional Horizontal Scroll */}
      {showNowPill && (
        <HudPill
          key="now"
          shrink={autoFit}
          label={currentIsWaiting ? "INPUT" : "NOW"}
          reserveLabel={stable && isHorizontal && waitingThreadCount > 0 ? "INPUT" : undefined}
          horizontal={isHorizontal}
          compact={compact}
          ultraCompact={ultraCompact}
          dark={dark}
          pillOpacity={settings.pillOpacity}
          labelFontSize={labelSize}
          fontFamily={pillFontFamily}
          highlight={currentIsWaiting ? "amber" : "none"}
          onClick={handlePillClick}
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
              className={cn(
                "flex items-center gap-1.5 overflow-hidden",
                !isHorizontal && "flex-1 min-w-0",
              )}
              style={
                isHorizontal
                  ? { width: isTaskbar && !autoFit ? tickerTextWidth : "max-content", maxWidth: tickerTextWidth }
                  : undefined
              }
            >
              <div
                key={JSON.stringify([currentKey, currentTitle])}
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
                  reserveTitles={stable ? activeThreads.map(getThreadDisplayLabel) : undefined}
                  onAdvance={rotating ? () => setSelected(nextOrder[(safeTickerIdx + 1) % nextOrder.length]) : undefined}
                  enabled={settings.scrollThreadTitle}
                  fontSize={isHorizontal ? Math.max(10, valueSize - 1) : Math.max(10.5, valueSize - 0.5)}
                  color={textPrimary}
                  fontFamily={pillFontFamily}
                />
              </div>
              {activeThreads.length > 1 && (
                <span
                  className="tabular-nums shrink-0 leading-none"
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
                className="tabular-nums shrink-0 leading-none"
                style={{
                  fontSize: Math.max(9.5, valueSize - 2),
                  fontFamily: pillFontFamily,
                  color: currentIsWaiting ? waitingText : textMuted,
                }}
              >
                <span className="inline-grid justify-items-end">
                  {stable && activeThreads.map((t) => (
                    <span key={threadKey(t)} aria-hidden className="col-start-1 row-start-1 invisible">
                      {formatElapsed(t.startedAt ?? t.updatedAt, nowMs)}
                    </span>
                  ))}
                  <span className="col-start-1 row-start-1">
                    {formatElapsed(currentThread.startedAt ?? currentThread.updatedAt, nowMs)}
                  </span>
                </span>
              </span>
            </div>
          ) : (
            <span
              className="leading-none"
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

      {showLimitsPill && (
        <div
          key="limits"
          ref={limitsZoneRef}
          onClick={() => openPopoverTab("limits")}
          onMouseEnter={() => engageLimitsReveal({ directHover: true })}
          className={cn("flex shrink-0 cursor-pointer", !isHorizontal && "w-full")}
        >
        <HudPill
          label={showQuotaLabel ? quotaLabel : undefined}
          horizontal={isHorizontal}
          compact={compact}
          ultraCompact={ultraCompact}
          dark={dark}
          pillOpacity={settings.pillOpacity}
          labelFontSize={labelSize}
          fontFamily={pillFontFamily}
          highlight={anyVisibleLimitExhausted ? "rose" : "none"}
          title={`Provider quota ${quotaMode === "remaining" ? "remaining" : "used"} · Hover near or over limits to reveal percentages · Click to view usage`}
        >
          <div
            className={cn(
              "flex items-center gap-2.5",
              isHorizontal ? "flex-nowrap" : "flex-wrap justify-end",
            )}
          >
            {!showQuotaLabel && <span className="sr-only">{quotaLabel}</span>}
            {visibleProviderLimits.map((prov) => {
              const winCount = prov.windows.length;
              const activeIdx = activeWindowIndex(prov);
              const activeWin = prov.windows[activeIdx];
              if (!activeWin) return null;
              const nextWin = winCount > 1 ? prov.windows[(activeIdx + 1) % winCount] : null;
              const percent = providerQuotaPercent(activeWin, quotaMode);
              const pace = paceEnabled && !prov.rateLimitResetsAt
                ? quotaPace(activeWin, quotaMode, nowMs)
                : null;
              const isExhausted = activeWin.isExact && activeWin.usedPercent >= 100;
              const isHigh = Boolean(prov.rateLimitResetsAt) || (activeWin.isExact && activeWin.usedPercent >= 90);
              const showPercent = limitsRevealActive;
              const ringColor = activeWin.isExact
                ? getLimitRingColor(prov, activeWin.usedPercent)
                : trackColor;
              const poolTag = activeWin.pool ? `${activeWin.pool} · ` : "";
              const shared = prov.sharedWindows ?? [];
              const sharedSummary = shared.map((win) => {
                const value = providerQuotaPercent(win, quotaMode);
                return `${win.label} ${formatQuotaPercent(value)}`;
              });
              const tip = [
                `${prov.label} · ${poolTag}${activeWin.label}`,
                formatProviderRateLimit(prov.rateLimitResetsAt),
                formatQuotaWindow(activeWin, quotaMode, pace ? nowMs : undefined, pace),
                sharedSummary.length > 0
                  ? `${shared.find((w) => w.pool)?.pool ?? "Shared pool"} (${quotaMode === "remaining" ? "remaining" : "used"}) · ${sharedSummary.join(" · ")}`
                  : "",
              ]
                .filter(Boolean)
                .join("\n");

              return (
                <div key={prov.id} className="inline-flex shrink-0 items-stretch">
                  <button
                    type="button"
                    aria-label={`View usage for ${prov.label}, ${activeWin.label}, ${formatQuotaPercent(percent)} ${quotaLabel}`}
                    title={`${tip}\nClick to view usage`}
                    className="pressable inline-flex items-center gap-1 rounded-full cursor-pointer"
                  >
                    {effectiveGaugeStyle === "ring" ? (
                      <LimitRing
                        pace={pace?.marker}
                        percent={percent ?? 0}
                        exhausted={isExhausted}
                        size={Math.max(13, Math.round(valueSize * 1.12))}
                        strokeColor={ringColor}
                        trackColor={trackColor}
                      />
                    ) : (
                      <LimitBar
                        percent={percent ?? 0}
                        exhausted={isExhausted}
                        width={ultraCompact ? 16 : compact ? 18 : 22}
                        height={5}
                        fillColor={ringColor}
                        trackColor={trackColor}
                      />
                    )}
                    <span
                      className="tabular-nums font-medium leading-none whitespace-nowrap"
                      style={{
                        fontSize: Math.max(9.5, valueSize - 2),
                        fontFamily: pillFontFamily,
                        color: isHigh ? offlineRed : textPrimary,
                      }}
                    >
                      {prov.shortLabel}
                    </span>
                  </button>
                  <QuotaValueMorph
                    providerId={prov.id}
                    label={isTaskbar ? dockQuotaLabel(activeWin.label) : activeWin.label}
                    percentText={formatQuotaPercent(percent)}
                    showPercent={showPercent}
                    stableWidth={autoFit}
                    fontSize={Math.max(9, valueSize - 3)}
                    fontFamily={pillFontFamily}
                    labelColor={textMuted}
                    percentColor={
                      isHigh
                        ? offlineRed
                        : activeWin.isExact
                          ? textPrimary
                          : textMuted
                    }
                    onMeasureDelta={handleMeasureLimitDelta}
                    title={nextWin ? `${tip}\nClick to switch to ${nextWin.label}` : `${tip}\nClick to view usage`}
                    cycleLabel={nextWin ? `Switch ${prov.label} from ${activeWin.label} to ${nextWin.label}` : undefined}
                    onCycle={nextWin ? (e) => handleCycleProviderWindow(e, prov.id, nextWin.id) : undefined}
                  />
                </div>
              );
            })}
          </div>
        </HudPill>
        </div>
      )}

      {/* ACT — Live 2.5-Minute Agent Action Cadence + Actions/Min */}
      {showActPill && (
        <HudPill
          key="act"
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
          key="vm"
          label="VM"
          horizontal={isHorizontal}
          compact={compact}
          ultraCompact={ultraCompact}
          dark={dark}
          pillOpacity={settings.pillOpacity}
          labelFontSize={labelSize}
          fontFamily={pillFontFamily}
          highlight={vmHighlight}
          onClick={() => openPopoverTab("cloud")}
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
    </HudRow>
  );

  const hudCapsule = showDragHandle ? (
    <div
      data-dragging={overlayDrag.dragging || undefined}
      onPointerDown={(e) => {
        const isGrip = (e.target as HTMLElement | null)?.closest("[data-drag-grip]") !== null;
        overlayDrag.onPointerDown(e, isGrip ? 0 : 5);
      }}
      onPointerMove={overlayDrag.onPointerMove}
      onPointerUp={overlayDrag.onPointerUp}
      onPointerCancel={overlayDrag.onPointerCancel}
      onLostPointerCapture={overlayDrag.onLostPointerCapture}
      onClickCapture={overlayDrag.onClickCapture}
      className={cn(
        "group/hud relative isolate flex",
        !isHorizontal && "flex-col",
        overlayDrag.dragging && "cursor-grabbing",
      )}
      style={{ color: textPrimary }}
    >
      <OverlayDragHandle
        horizontal={isHorizontal}
        disabled={dragDisabled}
        dragging={overlayDrag.dragging}
      />
      {hudPills}
      {/* Crossfade the two outlines while keeping their shared backdrop at the same brightness. */}
      <div
        aria-hidden="true"
        className={cn(
          "pointer-events-none absolute inset-0 -z-10 isolate",
          !dragDisabled &&
            "group-hover/hud:[--drag-reveal:1] group-data-[dragging=true]/hud:[--drag-reveal:1]",
        )}
      >
        <div
          className={cn(
            "absolute inset-0 transition-opacity duration-150 motion-reduce:transition-none",
            isHorizontal ? "left-5" : "top-5",
          )}
          style={{ ...capsuleAppearance, opacity: "calc(1 - var(--drag-reveal, 0))" }}
        />
        <div
          className="absolute inset-0 mix-blend-plus-lighter transition-opacity duration-150 motion-reduce:transition-none"
          style={{ ...capsuleAppearance, opacity: "var(--drag-reveal, 0)" }}
        />
      </div>
    </div>
  ) : hudPills;

  return (
    <div
      className={cn(
        "flex flex-col w-fit",
        alignRight ? "items-end" : alignCenter ? "items-center" : "items-start",
        expandUpward ? "justify-end" : "justify-start",
      )}
    >
      {popoverOpen && popoverTab !== "more" && expandUpward && (
        <ThreadPopover
          snapshot={snapshot}
          settings={settings}
          nowMs={nowMs}
          expandUpward
          initialTab={popoverTab}
          onClose={() => onPopoverOpenChange(false)}
          onTogglePlacement={onTogglePlacement}
          previewMode={previewMode}
        />
      )}

      {hudCapsule}

      {popoverOpen && popoverTab !== "more" && !expandUpward && (
        <ThreadPopover
          snapshot={snapshot}
          settings={settings}
          nowMs={nowMs}
          expandUpward={false}
          initialTab={popoverTab}
          onClose={() => onPopoverOpenChange(false)}
          onTogglePlacement={onTogglePlacement}
          previewMode={previewMode}
        />
      )}
    </div>
  );
};

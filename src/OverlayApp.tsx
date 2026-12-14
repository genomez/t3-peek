import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { OverlayHud } from "@/components/overlay/OverlayHud";
import { syncOverlayDimensions } from "@/lib/tauri";
import { useMonitorStore } from "@/stores/monitor-store";

export const OverlayApp: React.FC = () => {
  const snapshot = useMonitorStore((s) => s.snapshot);
  const settings = useMonitorStore((s) => s.settings);
  const taskbarMetrics = useMonitorStore((s) => s.taskbarMetrics);
  const platform = useMonitorStore((s) => s.platform);
  const recentAlert = useMonitorStore((s) => s.recentAlert);
  const init = useMonitorStore((s) => s.init);
  const updateSettings = useMonitorStore((s) => s.updateSettings);

  const [popoverOpen, setPopoverOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const lastSentSizeRef = useRef<{ w: number; h: number; popoverOpen: boolean } | null>(null);
  const reservedWidthRef = useRef(0);
  const shrinkTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pushSizeRef = useRef<() => void>(() => {});
  const padPxRef = useRef(3);

  const isTaskbar = settings.placementMode === "taskbar";
  const hasFloatingShadow = !isTaskbar && settings.pillShadow;
  const padPx = hasFloatingShadow ? 16 : 3;
  useLayoutEffect(() => {
    padPxRef.current = padPx;
  }, [padPx]);
  const alignRight =
    (isTaskbar && settings.taskbarSide === "leftOfTray") ||
    (!isTaskbar && settings.anchor.endsWith("Right"));
  const alignCenter =
    !isTaskbar &&
    (settings.anchor === "topCenter" || settings.anchor === "bottomCenter");

  useEffect(() => {
    let cleanup: (() => void) | undefined;
    void init({ playSounds: true }).then((fn) => {
      cleanup = fn;
    });
    return () => cleanup?.();
  }, [init]);

  useEffect(() => {
    if (settings.clickThroughLocked && popoverOpen) {
      setPopoverOpen(false);
    }
  }, [settings.clickThroughLocked, popoverOpen]);

  useEffect(() => {
    if (!popoverOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setPopoverOpen(false);
    };
    const onBlur = () => setPopoverOpen(false);
    window.addEventListener("keydown", onKey);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("blur", onBlur);
    };
  }, [popoverOpen]);

  useEffect(() => {
    return () => {
      if (shrinkTimerRef.current) {
        clearTimeout(shrinkTimerRef.current);
      }
    };
  }, []);

  const handleLimitsExpandChange = useCallback((expanded: boolean, extraWidthPx: number) => {
    if (shrinkTimerRef.current) {
      clearTimeout(shrinkTimerRef.current);
      shrinkTimerRef.current = null;
    }

    if (expanded) {
      const el = containerRef.current;
      if (el && extraWidthPx > 0) {
        const rect = el.getBoundingClientRect();
        const currentW = Math.ceil(Math.max(rect.width, el.scrollWidth) + padPxRef.current * 2);
        reservedWidthRef.current = Math.max(
          reservedWidthRef.current,
          currentW + Math.ceil(extraWidthPx) + 4,
        );
        pushSizeRef.current();
      }
      return;
    }

    if (reservedWidthRef.current > 0) {
      shrinkTimerRef.current = setTimeout(() => {
        shrinkTimerRef.current = null;
        reservedWidthRef.current = 0;
        pushSizeRef.current();
      }, 210);
    }
  }, []);

  useLayoutEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    lastSentSizeRef.current = null;
    const pushSize = () => {
      const rect = el.getBoundingClientRect();
      const measuredW = Math.ceil(Math.max(rect.width, el.scrollWidth) + padPx * 2);
      const w = Math.max(measuredW, reservedWidthRef.current);
      const h = Math.ceil(Math.max(rect.height, el.scrollHeight) + padPx * 2);
      const prev = lastSentSizeRef.current;
      if (
        w > 40 &&
        h > 20 &&
        (!prev || prev.w !== w || prev.h !== h || prev.popoverOpen !== popoverOpen)
      ) {
        lastSentSizeRef.current = { w, h, popoverOpen };
        void syncOverlayDimensions(w, h, popoverOpen);
      }
    };

    pushSizeRef.current = pushSize;
    pushSize();
    const ro = new ResizeObserver(pushSize);
    ro.observe(el);
    return () => ro.disconnect();
  }, [
    popoverOpen,
    padPx,
    settings.placementMode,
    settings.taskbarSide,
    settings.orientation,
    settings.anchor,
    settings.hudPreset,
    settings.pillFont,
    settings.labelFontSize,
    settings.valueFontSize,
    settings.showProviderLimits,
    settings.showAttentionPill,
    settings.taskbarAutoFit,
    settings.pillShadow,
    snapshot.providerLimits?.length,
    taskbarMetrics.availableWidth,
  ]);

  const handleTogglePlacement = () => {
    setPopoverOpen(false);
    void updateSettings({
      placementMode: settings.placementMode === "taskbar" ? "floating" : "taskbar",
    });
  };

  return (
    <div
      className="min-h-screen min-w-full w-max flex bg-transparent"
      style={{
        padding: padPx,
        alignItems:
          (isTaskbar && platform !== "macos") ||
          (!isTaskbar && settings.anchor.startsWith("bottom"))
            ? "flex-end"
            : "flex-start",
        justifyContent: alignRight
          ? "flex-end"
          : alignCenter
            ? "center"
            : "flex-start",
      }}
      onContextMenu={(e) => e.preventDefault()}
    >
      <div ref={containerRef} className="w-fit h-fit shrink-0">
        <OverlayHud
          snapshot={snapshot}
          settings={settings}
          taskbarMetrics={taskbarMetrics}
          platform={platform}
          recentAlert={recentAlert}
          popoverOpen={popoverOpen}
          onPopoverOpenChange={setPopoverOpen}
          onTogglePlacement={handleTogglePlacement}
          onLimitsExpandChange={handleLimitsExpandChange}
        />
      </div>
    </div>
  );
};

export default OverlayApp;

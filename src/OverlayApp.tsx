import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { OverlayHud } from "@/components/overlay/OverlayHud";
import { syncOverlayDimensions } from "@/lib/tauri";
import { getFloatingOffset } from "@/lib/utils";
import { useMonitorStore } from "@/stores/monitor-store";

export const OverlayApp: React.FC = () => {
  const snapshot = useMonitorStore((s) => s.snapshot);
  const settings = useMonitorStore((s) => s.settings);
  const monitors = useMonitorStore((s) => s.monitors);
  const taskbarMetrics = useMonitorStore((s) => s.taskbarMetrics);
  const platform = useMonitorStore((s) => s.platform);
  const recentAlert = useMonitorStore((s) => s.recentAlert);
  const init = useMonitorStore((s) => s.init);
  const updateSettings = useMonitorStore((s) => s.updateSettings);

  const [popoverOpen, setPopoverOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const lastSentSizeRef = useRef<{ w: number; h: number; popoverOpen: boolean } | null>(null);
  const morphHeadroomRef = useRef(0);
  const morphBusyRef = useRef(false);
  const morphCooldownTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pushSizeRef = useRef<() => void>(() => {});

  const isTaskbar = settings.placementMode === "taskbar";
  const anchor = getFloatingOffset(settings, monitors)?.anchor ?? settings.anchor;
  const hasFloatingShadow = !isTaskbar && settings.pillShadow;
  const padPx = hasFloatingShadow ? 16 : 3;
  const alignRight =
    (isTaskbar && settings.taskbarSide === "leftOfTray") ||
    (!isTaskbar && anchor.endsWith("Right"));
  const alignCenter =
    !isTaskbar &&
    (anchor === "topCenter" || anchor === "bottomCenter");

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
      if (morphCooldownTimerRef.current) {
        clearTimeout(morphCooldownTimerRef.current);
      }
    };
  }, []);

  const handleLimitsMorphStateChange = useCallback(
    ({ active, headroomPx }: { active: boolean; headroomPx: number }) => {
      const nextHeadroom = Math.ceil(Math.max(0, headroomPx));
      const headroomChanged = morphHeadroomRef.current !== nextHeadroom;
      morphHeadroomRef.current = nextHeadroom;

      if (morphCooldownTimerRef.current) {
        clearTimeout(morphCooldownTimerRef.current);
        morphCooldownTimerRef.current = null;
      }

      if (active) {
        morphBusyRef.current = true;
        pushSizeRef.current();
        return;
      }

      if (morphBusyRef.current) {
        // Hold window bounds steady until the 170ms collapse completes so WebView2 never
        // desyncs against a Win32 HWND resize/reposition on the final frame.
        morphCooldownTimerRef.current = setTimeout(() => {
          morphCooldownTimerRef.current = null;
          morphBusyRef.current = false;
          pushSizeRef.current();
        }, 220);
      } else if (headroomChanged) {
        pushSizeRef.current();
      }
    },
    [],
  );

  useLayoutEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    lastSentSizeRef.current = null;
    const pushSize = () => {
      const rect = el.getBoundingClientRect();
      const measuredW = Math.ceil(Math.max(rect.width, el.scrollWidth) + padPx * 2);
      const h = Math.ceil(Math.max(rect.height, el.scrollHeight) + padPx * 2);
      const prev = lastSentSizeRef.current;
      const w = morphBusyRef.current
        ? Math.max(measuredW, prev?.w ?? measuredW)
        : measuredW + (morphHeadroomRef.current > 0 ? morphHeadroomRef.current + 4 : 0);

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
    anchor,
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
          (!isTaskbar && anchor.startsWith("bottom"))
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
          anchor={anchor}
          taskbarMetrics={taskbarMetrics}
          platform={platform}
          recentAlert={recentAlert}
          popoverOpen={popoverOpen}
          onPopoverOpenChange={setPopoverOpen}
          onTogglePlacement={handleTogglePlacement}
          onLimitsMorphStateChange={handleLimitsMorphStateChange}
        />
      </div>
    </div>
  );
};

export default OverlayApp;

import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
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

  const isTaskbar = settings.placementMode === "taskbar";
  const hasFloatingShadow = !isTaskbar && settings.pillShadow;
  const padPx = hasFloatingShadow ? 16 : 3;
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

  useLayoutEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const pushSize = () => {
      const rect = el.getBoundingClientRect();
      const w = Math.ceil(Math.max(rect.width, el.scrollWidth) + padPx * 2);
      const h = Math.ceil(Math.max(rect.height, el.scrollHeight) + padPx * 2);
      if (w > 40 && h > 20) {
        void syncOverlayDimensions(w, h, popoverOpen);
      }
    };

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
        />
      </div>
    </div>
  );
};

export default OverlayApp;

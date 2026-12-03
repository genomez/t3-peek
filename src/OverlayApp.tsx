import React, { useEffect, useRef, useState } from "react";
import { OverlayHud } from "@/components/overlay/OverlayHud";
import { syncOverlayDimensions } from "@/lib/tauri";
import { useMonitorStore } from "@/stores/monitor-store";

export const OverlayApp: React.FC = () => {
  const snapshot = useMonitorStore((s) => s.snapshot);
  const settings = useMonitorStore((s) => s.settings);
  const recentAlert = useMonitorStore((s) => s.recentAlert);
  const init = useMonitorStore((s) => s.init);
  const updateSettings = useMonitorStore((s) => s.updateSettings);

  const [popoverOpen, setPopoverOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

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
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [popoverOpen]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const pushSize = () => {
      const rect = el.getBoundingClientRect();
      const w = Math.ceil(Math.max(rect.width, el.scrollWidth) + 12);
      const h = Math.ceil(Math.max(rect.height, el.scrollHeight) + 12);
      if (w > 40 && h > 24) {
        void syncOverlayDimensions(w, h, popoverOpen);
      }
    };

    pushSize();
    const ro = new ResizeObserver(pushSize);
    ro.observe(el);
    return () => ro.disconnect();
  }, [popoverOpen, settings.placementMode, settings.orientation, settings.anchor]);

  const handleTogglePlacement = () => {
    setPopoverOpen(false);
    void updateSettings({
      placementMode: settings.placementMode === "taskbar" ? "floating" : "taskbar",
    });
  };

  return (
    <div
      className="min-h-screen w-max flex p-1.5 bg-transparent"
      style={{
        alignItems:
          settings.placementMode === "taskbar" ||
          settings.anchor.startsWith("bottom")
            ? "flex-end"
            : "flex-start",
        justifyContent: "flex-start",
      }}
      onContextMenu={(e) => e.preventDefault()}
    >
      <div ref={containerRef} className="w-fit h-fit">
        <OverlayHud
          snapshot={snapshot}
          settings={settings}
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

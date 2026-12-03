import React, { useEffect, useRef, useState } from "react";
import ReactDOM from "react-dom/client";
import { OverlayHud } from "@/components/overlay/OverlayHud";
import { syncOverlayDimensions } from "@/lib/tauri";
import { useMonitorStore } from "@/stores/monitor-store";
import "@/styles/index.css";

const OverlayApp: React.FC = () => {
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

  // Close popover if user locks click-through mode
  useEffect(() => {
    if (settings.clickThroughLocked && popoverOpen) {
      setPopoverOpen(false);
    }
  }, [settings.clickThroughLocked, popoverOpen]);

  // Escape key closes popover
  useEffect(() => {
    if (!popoverOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setPopoverOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [popoverOpen]);

  // Keep transparent Tauri window sized tightly to HUD + popover
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const pushSize = () => {
      const rect = el.getBoundingClientRect();
      const w = Math.ceil(rect.width + 8);
      const h = Math.ceil(rect.height + 8);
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
      className="min-h-screen w-full flex p-1 bg-transparent"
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

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <OverlayApp />
  </React.StrictMode>,
);

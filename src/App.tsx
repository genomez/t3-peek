import React, { useEffect, useRef, useState } from "react";
import * as Tabs from "@radix-ui/react-tabs";
import { Download, Loader2, X } from "lucide-react";
import { OverlayHud } from "@/components/overlay/OverlayHud";
import { AlertsTab } from "@/components/settings/AlertsTab";
import { EnvironmentsTab } from "@/components/settings/EnvironmentsTab";
import { MetricsTab } from "@/components/settings/MetricsTab";
import { StyleTab } from "@/components/settings/StyleTab";
import { TopBar } from "@/components/settings/TopBar";
import { cn } from "@/lib/utils";
import { useMonitorStore } from "@/stores/monitor-store";

export const App: React.FC = () => {
  const snapshot = useMonitorStore((s) => s.snapshot);
  const settings = useMonitorStore((s) => s.settings);
  const taskbarMetrics = useMonitorStore((s) => s.taskbarMetrics);
  const recentAlert = useMonitorStore((s) => s.recentAlert);
  const availableUpdate = useMonitorStore((s) => s.availableUpdate);
  const updateStatus = useMonitorStore((s) => s.updateStatus);
  const updateProgress = useMonitorStore((s) => s.updateProgress);
  const init = useMonitorStore((s) => s.init);
  const updateSettings = useMonitorStore((s) => s.updateSettings);
  const installAvailableUpdate = useMonitorStore((s) => s.installAvailableUpdate);
  const dismissUpdateBanner = useMonitorStore((s) => s.dismissUpdateBanner);

  const [previewBackdrop, setPreviewBackdrop] = useState<"dark" | "light">("dark");
  const [previewPopoverOpen, setPreviewPopoverOpen] = useState(false);
  const [previewScale, setPreviewScale] = useState(1);
  const stageRef = useRef<HTMLDivElement>(null);
  const hudRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cleanup: (() => void) | undefined;
    void init({ playSounds: false, checkUpdates: true }).then((fn) => {
      cleanup = fn;
    });
    return () => cleanup?.();
  }, [init]);

  useEffect(() => {
    const stage = stageRef.current;
    const hud = hudRef.current;
    if (!stage || !hud) return;

    const recalc = () => {
      const avail = Math.max(240, stage.clientWidth - 48);
      const natural = hud.scrollWidth;
      setPreviewScale(natural > avail ? Math.max(0.72, avail / natural) : 1);
    };

    recalc();
    const ro = new ResizeObserver(recalc);
    ro.observe(stage);
    ro.observe(hud);
    return () => ro.disconnect();
  }, [settings, snapshot.workingCount, snapshot.environments.length]);

  const isBusyUpdating =
    updateStatus === "downloading" || updateStatus === "installing";

  return (
    <div className="h-screen bg-[#101012] text-[#f4f4f5] flex flex-col overflow-hidden border border-[rgba(255,255,255,0.08)]">
      <TopBar />

      {availableUpdate && (
        <div className="shrink-0 flex items-center justify-between gap-4 px-7 py-2.5 bg-[#17171c] border-b border-[rgba(255,255,255,0.08)]">
          <div className="flex items-center gap-2.5 min-w-0 text-[12.5px]">
            <span className="h-1.5 w-1.5 rounded-full bg-[#22c55e] shrink-0" />
            <span className="font-medium text-[#f4f4f5] truncate">
              T3 Peek v{availableUpdate.version} is available
            </span>
            {isBusyUpdating && updateProgress !== null && (
              <span className="font-mono-num text-[11.5px] text-[#a1a1aa] shrink-0">
                {updateProgress}%
              </span>
            )}
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void installAvailableUpdate()}
              disabled={isBusyUpdating}
              className="pressable inline-flex items-center gap-1.5 rounded-md bg-[#f4f4f5] hover:bg-white px-3 py-1 text-[11.5px] font-medium text-[#101012] cursor-pointer disabled:opacity-60"
            >
              {isBusyUpdating ? (
                <Loader2 className="w-3 h-3 animate-spin" />
              ) : (
                <Download className="w-3 h-3" strokeWidth={1.8} />
              )}
              {updateStatus === "installing"
                ? "Restarting…"
                : updateStatus === "downloading"
                  ? "Downloading…"
                  : "Update & restart"}
            </button>
            {!isBusyUpdating && (
              <button
                type="button"
                onClick={dismissUpdateBanner}
                aria-label="Dismiss update banner"
                className="pressable rounded-md p-1 text-[#71717a] hover:text-[#f4f4f5] cursor-pointer"
              >
                <X className="w-3.5 h-3.5" strokeWidth={1.6} />
              </button>
            )}
          </div>
        </div>
      )}

      <Tabs.Root defaultValue="display" className="flex-1 flex flex-col min-h-0">
        {/* Clean Underline Tab Bar */}
        <Tabs.List className="shrink-0 flex items-center gap-7 px-7 border-b border-[rgba(255,255,255,0.08)] bg-[#101012]">
          {(
            [
              ["display", "Display"],
              ["appearance", "Appearance"],
              ["sources", "Sources"],
              ["preferences", "Preferences"],
            ] as const
          ).map(([value, label]) => (
            <Tabs.Trigger
              key={value}
              value={value}
              className="relative py-3.5 text-[13.5px] font-medium text-[#71717a] hover:text-[#d4d4d8] data-[state=active]:text-[#f4f4f5] cursor-pointer transition-colors outline-none data-[state=active]:after:content-[''] data-[state=active]:after:absolute data-[state=active]:after:inset-x-0 data-[state=active]:after:bottom-0 data-[state=active]:after:h-[1.5px] data-[state=active]:after:bg-[#f4f4f5]"
            >
              {label}
            </Tabs.Trigger>
          ))}
        </Tabs.List>

        {/* Breathable Scrollable Content */}
        <main className="flex-1 overflow-y-auto px-7 py-6">
          <div className="max-w-[640px] mx-auto space-y-7 pb-4">
            {/* Quiet Matte Live Preview Strip */}
            <div className="rounded-[14px] border border-[rgba(255,255,255,0.08)] overflow-hidden">
              <div
                ref={stageRef}
                className="relative min-h-[112px] flex items-center justify-center px-6 py-8 transition-colors"
                style={{
                  backgroundColor: previewBackdrop === "dark" ? "#19191d" : "#e5e5e8",
                }}
              >
                <div
                  ref={hudRef}
                  style={
                    previewScale < 1
                      ? ({ zoom: previewScale } as React.CSSProperties)
                      : undefined
                  }
                >
                  <OverlayHud
                    snapshot={snapshot}
                    settings={settings}
                    taskbarMetrics={taskbarMetrics}
                    recentAlert={recentAlert}
                    popoverOpen={previewPopoverOpen}
                    onPopoverOpenChange={setPreviewPopoverOpen}
                    previewMode
                  />
                </div>

                {/* Live HUD theme switcher + preview backdrop toggle */}
                <div className="absolute right-3 bottom-2.5 flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      setPreviewBackdrop((prev) => (prev === "dark" ? "light" : "dark"))
                    }
                    title="Flip preview wallpaper background to check contrast"
                    className={cn(
                      "rounded px-1.5 py-0.5 text-[10.5px] font-medium cursor-pointer transition-colors",
                      previewBackdrop === "dark"
                        ? "text-white/40 hover:text-white/75"
                        : "text-black/45 hover:text-black/80",
                    )}
                  >
                    BG: {previewBackdrop}
                  </button>
                  <span
                    className={cn(
                      "h-2.5 w-px",
                      previewBackdrop === "dark" ? "bg-white/15" : "bg-black/15",
                    )}
                  />
                  {(["dark", "light"] as const).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => {
                        void updateSettings({ themeMode: mode });
                      }}
                      title={`Switch HUD pill to ${mode} theme`}
                      className={cn(
                        "rounded px-1.5 py-0.5 text-[10.5px] font-medium capitalize cursor-pointer transition-colors",
                        settings.themeMode === mode
                          ? previewBackdrop === "dark"
                            ? "bg-white/14 text-white"
                            : "bg-black/12 text-black"
                          : previewBackdrop === "dark"
                            ? "text-white/40 hover:text-white/70"
                            : "text-black/40 hover:text-black/75",
                      )}
                    >
                      {mode}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <Tabs.Content value="display" className="outline-none">
              <MetricsTab />
            </Tabs.Content>
            <Tabs.Content value="appearance" className="outline-none">
              <StyleTab />
            </Tabs.Content>
            <Tabs.Content value="sources" className="outline-none">
              <EnvironmentsTab />
            </Tabs.Content>
            <Tabs.Content value="preferences" className="outline-none">
              <AlertsTab />
            </Tabs.Content>
          </div>
        </main>
      </Tabs.Root>
    </div>
  );
};

export default App;

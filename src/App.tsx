import React, { useEffect, useRef, useState } from "react";
import * as Tabs from "@radix-ui/react-tabs";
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
  const init = useMonitorStore((s) => s.init);
  const updateSettings = useMonitorStore((s) => s.updateSettings);

  const [previewBackdrop, setPreviewBackdrop] = useState<"dark" | "light">("dark");
  const [previewPopoverOpen, setPreviewPopoverOpen] = useState(false);
  const [previewScale, setPreviewScale] = useState(1);
  const stageRef = useRef<HTMLDivElement>(null);
  const hudRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cleanup: (() => void) | undefined;
    void init({ playSounds: false }).then((fn) => {
      cleanup = fn;
    });
    return () => cleanup?.();
  }, [init]);

  useEffect(() => {
    const stage = stageRef.current;
    const hud = hudRef.current;
    if (!stage || !hud) return;

    const recalc = () => {
      const avail = Math.max(240, stage.clientWidth - 40);
      const natural = hud.scrollWidth;
      setPreviewScale(natural > avail ? Math.max(0.72, avail / natural) : 1);
    };

    recalc();
    const ro = new ResizeObserver(recalc);
    ro.observe(stage);
    ro.observe(hud);
    return () => ro.disconnect();
  }, [settings, snapshot.workingCount, snapshot.environments.length]);

  return (
    <div className="h-screen bg-[#101012] text-[#f4f4f5] flex flex-col overflow-hidden border border-[rgba(255,255,255,0.08)]">
      <TopBar />

      <Tabs.Root defaultValue="display" className="flex-1 flex flex-col min-h-0">
        {/* Clean Underline Tab Bar */}
        <Tabs.List className="shrink-0 flex items-center gap-6 px-6 border-b border-[rgba(255,255,255,0.08)] bg-[#101012]">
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
              className="relative py-3 text-[13px] font-medium text-[#71717a] hover:text-[#d4d4d8] data-[state=active]:text-[#f4f4f5] cursor-pointer transition-colors outline-none data-[state=active]:after:content-[''] data-[state=active]:after:absolute data-[state=active]:after:inset-x-0 data-[state=active]:after:bottom-0 data-[state=active]:after:h-[1.5px] data-[state=active]:after:bg-[#f4f4f5]"
            >
              {label}
            </Tabs.Trigger>
          ))}
        </Tabs.List>

        {/* Scrollable Content */}
        <main className="flex-1 overflow-y-auto px-6 py-5">
          <div className="max-w-[600px] mx-auto space-y-6">
            {/* Quiet Matte Live Preview Strip */}
            <div className="rounded-[12px] border border-[rgba(255,255,255,0.08)] overflow-hidden">
              <div
                ref={stageRef}
                className="relative min-h-[88px] flex items-center justify-center px-5 py-6 transition-colors"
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
                <div className="absolute right-2.5 bottom-2 flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      setPreviewBackdrop((prev) => (prev === "dark" ? "light" : "dark"))
                    }
                    title="Flip preview wallpaper background to check contrast"
                    className={cn(
                      "rounded px-1.5 py-0.5 text-[10px] font-medium cursor-pointer transition-colors",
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

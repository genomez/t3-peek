import React, { useEffect, useRef, useState } from "react";
import * as Tabs from "@radix-ui/react-tabs";
import { Activity, Bell, Cloud, Info, Palette } from "lucide-react";
import { OverlayHud } from "@/components/overlay/OverlayHud";
import { AboutTab } from "@/components/settings/AboutTab";
import { AlertsTab } from "@/components/settings/AlertsTab";
import { EnvironmentsTab } from "@/components/settings/EnvironmentsTab";
import { MetricsTab } from "@/components/settings/MetricsTab";
import { StyleTab } from "@/components/settings/StyleTab";
import { TopBar } from "@/components/settings/TopBar";
import { cn } from "@/lib/utils";
import { useMonitorStore } from "@/stores/monitor-store";

type PreviewSurface = "dark" | "light" | "taskbar";

export const App: React.FC = () => {
  const snapshot = useMonitorStore((s) => s.snapshot);
  const settings = useMonitorStore((s) => s.settings);
  const recentAlert = useMonitorStore((s) => s.recentAlert);
  const init = useMonitorStore((s) => s.init);

  const [previewSurface, setPreviewSurface] = useState<PreviewSurface>("dark");
  const [previewPopoverOpen, setPreviewPopoverOpen] = useState(false);
  const [previewScale, setPreviewScale] = useState(1);
  const stageRef = useRef<HTMLDivElement>(null);
  const hudMeasureRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cleanup: (() => void) | undefined;
    void init({ playSounds: false }).then((fn) => {
      cleanup = fn;
    });
    return () => cleanup?.();
  }, [init]);

  // Auto-scale the preview HUD smoothly so all pills remain completely visible with zero clipping
  useEffect(() => {
    const stage = stageRef.current;
    const hud = hudMeasureRef.current;
    if (!stage || !hud) return;

    const recalc = () => {
      const avail = Math.max(240, stage.clientWidth - (previewSurface === "taskbar" ? 136 : 36));
      const natural = hud.scrollWidth;
      if (natural > avail) {
        setPreviewScale(Math.max(0.68, avail / natural));
      } else {
        setPreviewScale(1);
      }
    };

    recalc();
    const ro = new ResizeObserver(recalc);
    ro.observe(stage);
    ro.observe(hud);
    return () => ro.disconnect();
  }, [previewSurface, settings, snapshot.workingCount, snapshot.environments.length]);

  const effectivePreviewSettings =
    previewSurface === "taskbar"
      ? { ...settings, placementMode: "taskbar" as const }
      : settings;

  return (
    <div className="h-screen bg-[#0c0c0e] text-[#f5f2eb] flex flex-col overflow-hidden border border-[rgba(255,248,238,0.09)]">
      <TopBar />

      {/* Scrollable Workspace */}
      <main className="flex-1 overflow-y-auto px-5 py-4">
        <div className="max-w-[720px] mx-auto space-y-4">
          {/* Live Interactive HUD Preview Stage */}
          <section className="rounded-2xl border border-[rgba(255,248,238,0.08)] overflow-hidden bg-[#141418]">
            <div className="flex items-center justify-between px-3.5 py-2 border-b border-[rgba(255,248,238,0.06)]">
              <div className="flex items-center gap-2 text-[11.5px] font-medium text-[#c8c3b8]">
                <span>Live HUD Preview</span>
                <span className="text-white/25">·</span>
                <span className="text-[#8d8980]">
                  Click any pill to preview the thread drawer
                </span>
              </div>
              <div className="flex items-center gap-1 text-[11px]">
                {(
                  [
                    ["dark", "Dark"],
                    ["light", "Light"],
                    ["taskbar", "Taskbar"],
                  ] as [PreviewSurface, string][]
                ).map(([surface, label]) => (
                  <button
                    key={surface}
                    type="button"
                    onClick={() => setPreviewSurface(surface)}
                    className={cn(
                      "pressable rounded-md px-2 py-0.5 cursor-pointer transition-colors",
                      previewSurface === surface
                        ? "bg-white/[0.12] text-[#f5f2eb]"
                        : "text-[#8d8980] hover:text-[#e7e2d8]",
                    )}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div
              ref={stageRef}
              className={cn(
                "relative min-h-[116px] flex items-center justify-center px-4 py-5 overflow-hidden",
                previewSurface === "taskbar" && "items-end pb-0 px-0 pt-8",
              )}
              style={
                previewSurface === "light"
                  ? {
                      backgroundColor: "#e6e2da",
                      backgroundImage:
                        "radial-gradient(rgba(28,25,23,0.09) 1px, transparent 1px)",
                      backgroundSize: "16px 16px",
                    }
                  : {
                      backgroundColor: "#0f0f13",
                      backgroundImage:
                        "radial-gradient(rgba(255,248,238,0.06) 1px, transparent 1px)",
                      backgroundSize: "16px 16px",
                    }
              }
            >
              {previewSurface === "taskbar" ? (
                <div className="w-full h-[46px] bg-[#18181d]/95 border-t border-white/[0.08] px-4 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2 opacity-40 shrink-0">
                    <div className="w-5 h-5 rounded bg-sky-400/60" />
                    <div className="w-5 h-5 rounded bg-white/30" />
                    <div className="w-5 h-5 rounded bg-amber-300/50" />
                  </div>
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      ref={hudMeasureRef}
                      style={{
                        transform: previewScale < 1 ? `scale(${previewScale})` : undefined,
                        transformOrigin: "right center",
                      }}
                    >
                      <OverlayHud
                        snapshot={snapshot}
                        settings={effectivePreviewSettings}
                        recentAlert={recentAlert}
                        popoverOpen={previewPopoverOpen}
                        onPopoverOpenChange={setPreviewPopoverOpen}
                        previewMode
                      />
                    </div>
                    <div className="text-right font-mono-num text-[10px] leading-tight text-white/45 shrink-0">
                      <div>02:18</div>
                      <div>12/04</div>
                    </div>
                  </div>
                </div>
              ) : (
                <div
                  ref={hudMeasureRef}
                  style={{
                    transform: previewScale < 1 ? `scale(${previewScale})` : undefined,
                    transformOrigin: "center center",
                  }}
                >
                  <OverlayHud
                    snapshot={snapshot}
                    settings={effectivePreviewSettings}
                    recentAlert={recentAlert}
                    popoverOpen={previewPopoverOpen}
                    onPopoverOpenChange={setPreviewPopoverOpen}
                    previewMode
                  />
                </div>
              )}
            </div>
          </section>

          {/* Navigation Tabs */}
          <Tabs.Root defaultValue="metrics" className="space-y-4">
            <Tabs.List className="grid grid-cols-5 gap-1 rounded-xl border border-[rgba(255,248,238,0.08)] bg-[#141418] p-1">
              {[
                { value: "metrics", label: "Metrics", Icon: Activity },
                { value: "style", label: "Style & Dock", Icon: Palette },
                { value: "environments", label: "Environments", Icon: Cloud },
                { value: "alerts", label: "Alerts", Icon: Bell },
                { value: "about", label: "About", Icon: Info },
              ].map(({ value, label, Icon }) => (
                <Tabs.Trigger
                  key={value}
                  value={value}
                  className="pressable inline-flex items-center justify-center gap-1.5 rounded-lg py-2 text-[12px] font-medium text-[#9b978f] hover:text-[#f5f2eb] data-[state=active]:bg-white/[0.10] data-[state=active]:text-[#f5f2eb] cursor-pointer transition-colors"
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{label}</span>
                </Tabs.Trigger>
              ))}
            </Tabs.List>

            <Tabs.Content value="metrics" className="outline-none">
              <MetricsTab />
            </Tabs.Content>
            <Tabs.Content value="style" className="outline-none">
              <StyleTab />
            </Tabs.Content>
            <Tabs.Content value="environments" className="outline-none">
              <EnvironmentsTab />
            </Tabs.Content>
            <Tabs.Content value="alerts" className="outline-none">
              <AlertsTab />
            </Tabs.Content>
            <Tabs.Content value="about" className="outline-none">
              <AboutTab />
            </Tabs.Content>
          </Tabs.Root>
        </div>
      </main>
    </div>
  );
};

export default App;

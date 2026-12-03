import React, { useEffect, useState } from "react";
import * as Tabs from "@radix-ui/react-tabs";
import {
  Activity,
  Bell,
  Cloud,
  Eye,
  EyeOff,
  Info,
  Lock,
  Palette,
  Unlock,
} from "lucide-react";
import { OverlayHud } from "@/components/overlay/OverlayHud";
import { AboutTab } from "@/components/settings/AboutTab";
import { AlertsTab } from "@/components/settings/AlertsTab";
import { EnvironmentsTab } from "@/components/settings/EnvironmentsTab";
import { MetricsTab } from "@/components/settings/MetricsTab";
import { StyleTab } from "@/components/settings/StyleTab";
import { cn } from "@/lib/utils";
import { useMonitorStore } from "@/stores/monitor-store";

export const App: React.FC = () => {
  const snapshot = useMonitorStore((s) => s.snapshot);
  const settings = useMonitorStore((s) => s.settings);
  const recentAlert = useMonitorStore((s) => s.recentAlert);
  const init = useMonitorStore((s) => s.init);
  const updateSettings = useMonitorStore((s) => s.updateSettings);

  const [previewBackdrop, setPreviewBackdrop] = useState<"dark" | "light">("dark");
  const [previewPopoverOpen, setPreviewPopoverOpen] = useState(false);

  useEffect(() => {
    let cleanup: (() => void) | undefined;
    void init({ playSounds: false }).then((fn) => {
      cleanup = fn;
    });
    return () => cleanup?.();
  }, [init]);

  return (
    <div className="min-h-screen bg-[#0b0c0f] text-[#f4f4f6] flex flex-col">
      {/* Top Bar */}
      <header className="sticky top-0 z-20 border-b border-white/[0.07] bg-[#0b0c0f]/90 backdrop-blur-md px-5 py-3 flex items-center justify-between gap-4">
        <div className="flex items-center gap-2.5">
          <div className="h-7 w-7 rounded-lg bg-[#161920] border border-white/[0.10] flex items-center justify-center">
            <span
              className={cn(
                "h-2.5 w-2.5 rounded-full",
                snapshot.serverOnline ? "bg-emerald-400" : "bg-zinc-500",
              )}
            />
          </div>
          <div>
            <h1 className="font-display text-[15px] font-semibold leading-none tracking-tight text-white">
              T3 Monitor
            </h1>
            <p className="text-[11px] text-white/45 mt-0.5">
              {snapshot.serverOnline
                ? `Connected · ${snapshot.workingCount} working · ${snapshot.attentionCount} waiting`
                : "Waiting for local T3 Code server"}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() =>
              void updateSettings({ clickThroughLocked: !settings.clickThroughLocked })
            }
            className={cn(
              "pressable inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[12px] font-medium cursor-pointer",
              settings.clickThroughLocked
                ? "border-amber-400/40 bg-amber-500/15 text-amber-300"
                : "border-white/[0.10] bg-white/[0.04] text-white/75 hover:text-white hover:bg-white/[0.08]",
            )}
            title="Toggle click-through lock mode on the live HUD"
          >
            {settings.clickThroughLocked ? (
              <>
                <Lock className="w-3.5 h-3.5" />
                Locked
              </>
            ) : (
              <>
                <Unlock className="w-3.5 h-3.5" />
                Interactive
              </>
            )}
          </button>

          <button
            type="button"
            onClick={() =>
              void updateSettings({ overlayVisible: !settings.overlayVisible })
            }
            className={cn(
              "pressable inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-[12px] font-medium cursor-pointer",
              settings.overlayVisible
                ? "border-emerald-400/40 bg-emerald-500/15 text-emerald-300"
                : "border-white/[0.10] bg-white/[0.04] text-white/70 hover:text-white",
            )}
          >
            {settings.overlayVisible ? (
              <>
                <Eye className="w-3.5 h-3.5" />
                HUD On
              </>
            ) : (
              <>
                <EyeOff className="w-3.5 h-3.5" />
                HUD Hidden
              </>
            )}
          </button>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-[780px] w-full mx-auto px-5 py-4 space-y-4">
        {/* Live Interactive HUD Preview Stage */}
        <section className="rounded-2xl border border-white/[0.08] overflow-hidden">
          <div className="flex items-center justify-between px-3.5 py-2 bg-[#12141a] border-b border-white/[0.06]">
            <div className="flex items-center gap-2 text-[11.5px] font-medium text-white/65">
              <span>Live HUD Preview</span>
              <span className="text-white/30">·</span>
              <span className="text-white/45">
                {settings.placementMode === "taskbar"
                  ? "Taskbar Compact Mode"
                  : `${settings.orientation === "horizontal" ? "Horizontal" : "Vertical"} Floating`}
              </span>
            </div>
            <div className="flex items-center gap-1 text-[11px]">
              <button
                type="button"
                onClick={() => setPreviewBackdrop("dark")}
                className={cn(
                  "pressable rounded-md px-2 py-0.5 cursor-pointer",
                  previewBackdrop === "dark"
                    ? "bg-white/14 text-white"
                    : "text-white/45 hover:text-white/80",
                )}
              >
                Dark Desktop
              </button>
              <button
                type="button"
                onClick={() => setPreviewBackdrop("light")}
                className={cn(
                  "pressable rounded-md px-2 py-0.5 cursor-pointer",
                  previewBackdrop === "light"
                    ? "bg-white/14 text-white"
                    : "text-white/45 hover:text-white/80",
                )}
              >
                Light Desktop
              </button>
            </div>
          </div>

          <div
            className="relative min-h-[116px] flex items-center justify-center p-5 overflow-x-auto"
            style={{
              backgroundColor: previewBackdrop === "dark" ? "#0f1116" : "#dce3ec",
              backgroundImage:
                previewBackdrop === "dark"
                  ? "radial-gradient(rgba(255,255,255,0.06) 1px, transparent 1px)"
                  : "radial-gradient(rgba(15,23,42,0.10) 1px, transparent 1px)",
              backgroundSize: "16px 16px",
            }}
          >
            <OverlayHud
              snapshot={snapshot}
              settings={settings}
              recentAlert={recentAlert}
              popoverOpen={previewPopoverOpen}
              onPopoverOpenChange={setPreviewPopoverOpen}
              previewMode
            />
          </div>
        </section>

        {/* Tabs Navigation */}
        <Tabs.Root defaultValue="metrics" className="space-y-4">
          <Tabs.List className="grid grid-cols-5 gap-1 rounded-xl border border-white/[0.08] bg-[#12141a] p-1">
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
                className="pressable inline-flex items-center justify-center gap-1.5 rounded-lg py-2 text-[12px] font-medium text-white/55 hover:text-white/85 data-[state=active]:bg-white/[0.10] data-[state=active]:text-white cursor-pointer transition-colors"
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
      </main>
    </div>
  );
};

export default App;

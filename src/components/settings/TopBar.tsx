import React from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { Eye, EyeOff, Lock, Minus, Unlock, X } from "lucide-react";
import { HearthEmblem } from "@/components/overlay/MicroGauges";
import { isTauriRuntime } from "@/lib/tauri";
import { cn } from "@/lib/utils";
import { useMonitorStore } from "@/stores/monitor-store";

export const TopBar: React.FC = () => {
  const snapshot = useMonitorStore((s) => s.snapshot);
  const settings = useMonitorStore((s) => s.settings);
  const updateSettings = useMonitorStore((s) => s.updateSettings);

  const emblemStatus = !snapshot.serverOnline
    ? "offline"
    : snapshot.attentionCount > 0
      ? "attention"
      : snapshot.workingCount > 0
        ? "working"
        : "idle";

  const handleMouseDown = (e: React.MouseEvent) => {
    if (e.button !== 0 || !isTauriRuntime()) return;
    if ((e.target as HTMLElement).closest("button")) return;
    void getCurrentWindow().startDragging();
  };

  const handleMinimize = () => {
    if (!isTauriRuntime()) return;
    void getCurrentWindow().minimize();
  };

  const handleCloseToTray = () => {
    if (!isTauriRuntime()) return;
    void getCurrentWindow().hide();
  };

  return (
    <header
      onMouseDown={handleMouseDown}
      className="sticky top-0 z-30 h-[54px] shrink-0 select-none border-b border-[rgba(255,248,238,0.08)] bg-[#0e0e11]/95 backdrop-blur-md px-5 flex items-center justify-between gap-3 cursor-grab active:cursor-grabbing"
    >
      {/* Left: Brand + Cozy Status */}
      <div className="flex items-center gap-3 min-w-0">
        <HearthEmblem size={28} status={emblemStatus} />
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h1 className="font-display text-[15px] font-semibold tracking-[-0.005em] text-[#f5f2eb] leading-none">
              T3&nbsp;Hearth
            </h1>
            <span
              className={cn(
                "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10.5px] font-medium",
                !snapshot.serverOnline
                  ? "bg-white/[0.06] text-[#9b978f]"
                  : snapshot.attentionCount > 0
                    ? "bg-amber-500/15 text-amber-300"
                    : snapshot.workingCount > 0
                      ? "bg-emerald-500/15 text-emerald-300"
                      : "bg-white/[0.06] text-[#c8c3b8]",
              )}
            >
              <span
                className={cn(
                  "h-1.5 w-1.5 rounded-full",
                  !snapshot.serverOnline
                    ? "bg-zinc-500"
                    : snapshot.attentionCount > 0
                      ? "bg-amber-400"
                      : snapshot.workingCount > 0
                        ? "bg-emerald-400"
                        : "bg-amber-300/60",
                )}
              />
              {!snapshot.serverOnline
                ? "Offline"
                : snapshot.attentionCount > 0
                  ? `${snapshot.attentionCount} waiting · ${snapshot.workingCount} running`
                  : snapshot.workingCount > 0
                    ? `${snapshot.workingCount} working`
                    : "Quiet"}
            </span>
          </div>
          <p className="text-[11px] text-[#9b978f] truncate mt-0.5">
            Calm status HUD &amp; taskbar companion for T3 Code
          </p>
        </div>
      </div>

      {/* Right: Quick Controls + Native Window Chrome */}
      <div className="flex items-center gap-1.5 shrink-0">
        <button
          type="button"
          onClick={() =>
            void updateSettings({ clickThroughLocked: !settings.clickThroughLocked })
          }
          className={cn(
            "pressable inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11.5px] font-medium cursor-pointer",
            settings.clickThroughLocked
              ? "border-amber-400/40 bg-amber-500/15 text-amber-300"
              : "border-[rgba(255,248,238,0.10)] bg-white/[0.04] text-[#d6d1c7] hover:text-white hover:bg-white/[0.08]",
          )}
          title="Toggle click-through lock mode (Ctrl/Cmd+Shift+L)"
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
            "pressable inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11.5px] font-medium cursor-pointer",
            settings.overlayVisible
              ? "border-emerald-400/40 bg-emerald-500/15 text-emerald-300"
              : "border-[rgba(255,248,238,0.10)] bg-white/[0.04] text-[#9b978f] hover:text-white",
          )}
          title="Toggle live HUD overlay (Ctrl/Cmd+Shift+M)"
        >
          {settings.overlayVisible ? (
            <>
              <Eye className="w-3.5 h-3.5" />
              HUD On
            </>
          ) : (
            <>
              <EyeOff className="w-3.5 h-3.5" />
              Hidden
            </>
          )}
        </button>

        <div className="w-px h-4 bg-white/[0.08] mx-1" />

        <button
          type="button"
          onClick={handleMinimize}
          aria-label="Minimize"
          title="Minimize"
          className="pressable flex h-7 w-7 items-center justify-center rounded-lg text-[#9b978f] hover:bg-white/[0.08] hover:text-white cursor-pointer"
        >
          <Minus className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={handleCloseToTray}
          aria-label="Close to tray"
          title="Minimize to tray (HUD stays active)"
          className="pressable flex h-7 w-7 items-center justify-center rounded-lg text-[#9b978f] hover:bg-rose-500/20 hover:text-rose-300 cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    </header>
  );
};

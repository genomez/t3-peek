import React from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { Minus, X } from "lucide-react";
import logoUrl from "@/assets/logo.png";
import { ToggleSwitch } from "@/components/ui/Controls";
import { isTauriRuntime } from "@/lib/tauri";
import { useMonitorStore } from "@/stores/monitor-store";

export const TopBar: React.FC = () => {
  const snapshot = useMonitorStore((s) => s.snapshot);
  const settings = useMonitorStore((s) => s.settings);
  const updateSettings = useMonitorStore((s) => s.updateSettings);

  const dotColor = !snapshot.serverOnline
    ? "#52525b"
    : snapshot.attentionCount > 0
      ? "#eab308"
      : snapshot.workingCount > 0
        ? "#22c55e"
        : "#71717a";

  const handleMouseDown = (e: React.MouseEvent) => {
    if (e.button !== 0 || !isTauriRuntime()) return;
    if ((e.target as HTMLElement).closest("button")) return;
    void getCurrentWindow().startDragging();
  };

  return (
    <header
      onMouseDown={handleMouseDown}
      className="h-[54px] shrink-0 select-none border-b border-[rgba(255,255,255,0.08)] bg-[#101012] px-6 flex items-center justify-between cursor-grab active:cursor-grabbing"
    >
      <div className="flex items-center gap-3">
        <img
          src={logoUrl}
          alt="T3 Peek"
          className="h-6 w-6 rounded-[6px] object-contain shrink-0"
          draggable={false}
        />
        <span className="font-display text-[14.5px] font-semibold tracking-[-0.01em] text-[#f4f4f5]">
          T3 Peek
        </span>
        <span
          className="h-1.5 w-1.5 rounded-full shrink-0"
          style={{ backgroundColor: dotColor }}
          title={snapshot.serverOnline ? "Connected to T3 Code" : "T3 Code offline"}
        />
      </div>

      <div className="flex items-center gap-4">
        <div className="flex items-center gap-2.5">
          <span className="text-[12.5px] text-[#a1a1aa]">HUD</span>
          <ToggleSwitch
            checked={settings.overlayVisible}
            onCheckedChange={(v) => void updateSettings({ overlayVisible: v })}
            ariaLabel="Toggle HUD overlay visibility"
          />
        </div>

        <div className="w-px h-4 bg-white/[0.08]" />

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => {
              if (isTauriRuntime()) void getCurrentWindow().minimize();
            }}
            aria-label="Minimize"
            className="pressable flex h-7 w-7 items-center justify-center rounded-md text-[#71717a] hover:bg-white/[0.06] hover:text-[#f4f4f5] cursor-pointer"
          >
            <Minus className="w-4 h-4" strokeWidth={1.6} />
          </button>
          <button
            type="button"
            onClick={() => {
              if (isTauriRuntime()) void getCurrentWindow().hide();
            }}
            aria-label="Close to tray"
            title="Minimize to tray"
            className="pressable flex h-7 w-7 items-center justify-center rounded-md text-[#71717a] hover:bg-white/[0.06] hover:text-[#f4f4f5] cursor-pointer"
          >
            <X className="w-4 h-4" strokeWidth={1.6} />
          </button>
        </div>
      </div>
    </header>
  );
};

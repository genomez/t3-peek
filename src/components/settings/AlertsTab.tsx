import React, { useEffect, useState } from "react";
import { Volume2 } from "lucide-react";
import { RangeSlider, SectionCard, SettingRow, ToggleSwitch } from "@/components/ui/Controls";
import { playAlertCue } from "@/lib/sound";
import { getAutoStartIpc, setAutoStartIpc } from "@/lib/tauri";
import { useMonitorStore } from "@/stores/monitor-store";

export const AlertsTab: React.FC = () => {
  const settings = useMonitorStore((s) => s.settings);
  const platform = useMonitorStore((s) => s.platform);
  const updateSettings = useMonitorStore((s) => s.updateSettings);

  const [autoStart, setAutoStart] = useState(false);

  useEffect(() => {
    void getAutoStartIpc().then(setAutoStart);
  }, []);

  const handleAutoStart = async (enabled: boolean) => {
    setAutoStart(enabled);
    const actual = await setAutoStartIpc(enabled);
    setAutoStart(actual);
  };

  return (
    <div className="space-y-4">
      <SectionCard
        title="Alert Triggers"
        description="Highlight the HUD capsule and optionally notify you when thread states change."
      >
        <SettingRow
          label="Needs Attention (Approvals & Input)"
          hint="Fires immediately when an agent pauses for approval or asks a question."
          control={
            <ToggleSwitch
              checked={settings.alertOnAttention}
              onCheckedChange={(v) => void updateSettings({ alertOnAttention: v })}
              ariaLabel="Toggle Needs Attention alerts"
            />
          }
        />
        <SettingRow
          label="Thread Finished"
          hint="Fires when an actively running thread finishes cleanly."
          control={
            <ToggleSwitch
              checked={settings.alertOnComplete}
              onCheckedChange={(v) => void updateSettings({ alertOnComplete: v })}
              ariaLabel="Toggle Thread Finished alerts"
            />
          }
        />
        <SettingRow
          label="Thread Failed"
          hint="Fires when a running thread terminates with an error."
          control={
            <ToggleSwitch
              checked={settings.alertOnFailure}
              onCheckedChange={(v) => void updateSettings({ alertOnFailure: v })}
              ariaLabel="Toggle Thread Failed alerts"
            />
          }
        />
      </SectionCard>

      <SectionCard
        title="Delivery & Sound Cues"
        description="Clean synthesized desktop chimes and optional native OS banners."
      >
        <SettingRow
          label="Native OS Notifications"
          hint={
            platform === "macos"
              ? "Show macOS Notification Center banners for alerts."
              : "Show Windows toast notifications for alerts."
          }
          control={
            <ToggleSwitch
              checked={settings.enableOsNotifications}
              onCheckedChange={(v) => void updateSettings({ enableOsNotifications: v })}
              ariaLabel="Toggle native OS notifications"
            />
          }
        />
        <SettingRow
          label="Subtle Audio Cues"
          hint="Play soft non-intrusive chimes on completion, attention, or errors."
          control={
            <ToggleSwitch
              checked={settings.enableSoundCues}
              onCheckedChange={(v) => void updateSettings({ enableSoundCues: v })}
              ariaLabel="Toggle sound cues"
            />
          }
        />

        {settings.enableSoundCues && (
          <div className="space-y-3 pt-1">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[12px]">
                <span className="text-white/80 font-medium">Chime Volume</span>
                <span className="font-mono-num text-emerald-400">
                  {Math.round(settings.soundVolume * 100)}%
                </span>
              </div>
              <RangeSlider
                value={Math.round(settings.soundVolume * 100)}
                min={5}
                max={100}
                step={5}
                onValueChange={(v) => void updateSettings({ soundVolume: v / 100 })}
                ariaLabel="Chime volume"
              />
            </div>

            <div className="flex items-center gap-2">
              {(
                [
                  ["completed", "Preview Finished"],
                  ["attention", "Preview Input"],
                  ["failed", "Preview Failed"],
                ] as const
              ).map(([kind, label]) => (
                <button
                  key={kind}
                  type="button"
                  onClick={() => playAlertCue(kind, settings.soundVolume)}
                  className="pressable inline-flex items-center gap-1.5 rounded-lg border border-white/[0.09] bg-white/[0.04] hover:bg-white/[0.08] px-2.5 py-1.5 text-[11.5px] font-medium text-white/80 cursor-pointer"
                >
                  <Volume2 className="w-3.5 h-3.5 text-emerald-400" />
                  {label}
                </button>
              ))}
            </div>
          </div>
        )}
      </SectionCard>

      <SectionCard
        title="Startup & Global Shortcuts"
        description="Keep the HUD ready on login and control it from anywhere."
      >
        <SettingRow
          label={platform === "macos" ? "Launch at Login" : "Start with Windows"}
          hint="Launches minimized to the system tray with your HUD active."
          control={
            <ToggleSwitch
              checked={autoStart}
              onCheckedChange={(v) => void handleAutoStart(v)}
              ariaLabel="Toggle launch at login"
            />
          }
        />

        <div className="grid grid-cols-2 gap-2.5 pt-1">
          <div className="rounded-xl border border-white/[0.07] bg-[#0d0f14] px-3 py-2.5">
            <div className="text-[11px] text-white/45">Show / Hide HUD</div>
            <div className="font-mono-num mt-1 text-[12px] text-white/90">
              {settings.toggleOverlayShortcut.replace("CommandOrControl", platform === "macos" ? "Cmd" : "Ctrl")}
            </div>
          </div>
          <div className="rounded-xl border border-white/[0.07] bg-[#0d0f14] px-3 py-2.5">
            <div className="text-[11px] text-white/45">Toggle Click-Through Lock</div>
            <div className="font-mono-num mt-1 text-[12px] text-white/90">
              {settings.toggleLockShortcut.replace("CommandOrControl", platform === "macos" ? "Cmd" : "Ctrl")}
            </div>
          </div>
        </div>
      </SectionCard>
    </div>
  );
};

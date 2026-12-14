import React, { useEffect, useState } from "react";
import { Volume2 } from "lucide-react";
import logoUrl from "@/assets/logo.png";
import {
  KeycapSequence,
  RangeSlider,
  SettingRow,
  SettingsGroup,
  ToggleSwitch,
} from "@/components/ui/Controls";
import { playAlertCue } from "@/lib/sound";
import { getAutoStartIpc, setAutoStartIpc } from "@/lib/tauri";
import { useMonitorStore } from "@/stores/monitor-store";

export const AlertsTab: React.FC = () => {
  const settings = useMonitorStore((s) => s.settings);
  const snapshot = useMonitorStore((s) => s.snapshot);
  const appVersion = useMonitorStore((s) => s.appVersion);
  const platform = useMonitorStore((s) => s.platform);
  const updateSettings = useMonitorStore((s) => s.updateSettings);
  const resetSettings = useMonitorStore((s) => s.resetSettings);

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
    <div className="space-y-7">
      <SettingsGroup title="Notifications">
        <SettingRow
          label="Waiting for input"
          hint="Approvals and pending questions"
          control={
            <ToggleSwitch
              checked={settings.alertOnAttention}
              onCheckedChange={(v) => void updateSettings({ alertOnAttention: v })}
              ariaLabel="Alert when waiting for input"
            />
          }
        />
        <SettingRow
          label="Thread completed"
          control={
            <ToggleSwitch
              checked={settings.alertOnComplete}
              onCheckedChange={(v) => void updateSettings({ alertOnComplete: v })}
              ariaLabel="Alert on thread completion"
            />
          }
        />
        <SettingRow
          label="Thread failed"
          control={
            <ToggleSwitch
              checked={settings.alertOnFailure}
              onCheckedChange={(v) => void updateSettings({ alertOnFailure: v })}
              ariaLabel="Alert on thread failure"
            />
          }
        />
        <SettingRow
          label="Desktop notifications"
          control={
            <ToggleSwitch
              checked={settings.enableOsNotifications}
              onCheckedChange={(v) => void updateSettings({ enableOsNotifications: v })}
              ariaLabel="Toggle native OS notifications"
            />
          }
        />
      </SettingsGroup>

      <SettingsGroup title="Sound">
        <SettingRow
          label="Sound chimes"
          control={
            <ToggleSwitch
              checked={settings.enableSoundCues}
              onCheckedChange={(v) => void updateSettings({ enableSoundCues: v })}
              ariaLabel="Toggle sound cues"
            />
          }
        />

        {settings.enableSoundCues && (
          <div className="px-5 py-4 space-y-3.5">
            <div className="space-y-2">
              <div className="flex items-center justify-between text-[13.5px]">
                <span className="font-medium text-[#f4f4f5]">Volume</span>
                <span className="font-mono-num text-[12px] text-[#a1a1aa]">
                  {Math.round(settings.soundVolume * 100)}%
                </span>
              </div>
              <RangeSlider
                value={Math.round(settings.soundVolume * 100)}
                min={5}
                max={100}
                step={5}
                onValueChange={(v) => void updateSettings({ soundVolume: v / 100 })}
                ariaLabel="Sound volume"
              />
            </div>

            <div className="flex items-center gap-2.5">
              {(
                [
                  ["completed", "Finished"],
                  ["attention", "Waiting"],
                  ["failed", "Failed"],
                ] as const
              ).map(([kind, label]) => (
                <button
                  key={kind}
                  type="button"
                  onClick={() => playAlertCue(kind, settings.soundVolume)}
                  aria-label={`Preview ${label.toLowerCase()} sound`}
                  className="pressable inline-flex items-center gap-1.5 rounded-md border border-[rgba(255,255,255,0.08)] bg-[#1d1d21] hover:bg-[#27272a] px-3 py-1.5 text-[12px] font-medium text-[#d4d4d8] cursor-pointer"
                >
                  <Volume2 className="w-3.5 h-3.5 text-[#a1a1aa]" strokeWidth={1.6} />
                  {label}
                </button>
              ))}
            </div>
          </div>
        )}
      </SettingsGroup>

      <SettingsGroup title="System & shortcuts">
        <SettingRow
          label={platform === "macos" ? "Launch at login" : "Start with Windows"}
          hint="Starts minimized to tray"
          control={
            <ToggleSwitch
              checked={autoStart}
              onCheckedChange={(v) => void handleAutoStart(v)}
              ariaLabel="Toggle launch at login"
            />
          }
        />
        <SettingRow
          label="Show or hide HUD"
          control={
            <KeycapSequence shortcut={settings.toggleOverlayShortcut} platform={platform} />
          }
        />
        <SettingRow
          label="Toggle click-through lock"
          control={
            <KeycapSequence shortcut={settings.toggleLockShortcut} platform={platform} />
          }
        />
      </SettingsGroup>

      <SettingsGroup title="About">
        <div className="px-5 py-4 space-y-3">
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-2.5 text-[13px] text-[#a1a1aa] min-w-0">
              <img
                src={logoUrl}
                alt="T3 Peek"
                className="h-5 w-5 rounded-[5px] object-contain shrink-0"
                draggable={false}
              />
              <span className="font-medium text-[#f4f4f5]">T3 Peek</span>
              <span className="font-mono-num text-[#71717a]">v{appVersion}</span>
              {snapshot.serverVersion && (
                <span className="font-mono-num text-[#71717a] truncate">
                  · T3 Code v{snapshot.serverVersion}
                </span>
              )}
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => void resetSettings()}
                className="pressable rounded-md px-2.5 py-1.5 text-[12px] text-[#71717a] hover:text-[#f4f4f5] cursor-pointer"
              >
                Reset
              </button>
            </div>
          </div>

          <div className="text-[12px] text-[#a1a1aa]">This build uses manual updates.</div>
        </div>
      </SettingsGroup>
    </div>
  );
};

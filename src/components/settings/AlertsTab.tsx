import React, { useEffect, useState } from "react";
import { Download, Loader2, Volume2 } from "lucide-react";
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
  const availableUpdate = useMonitorStore((s) => s.availableUpdate);
  const updateStatus = useMonitorStore((s) => s.updateStatus);
  const updateProgress = useMonitorStore((s) => s.updateProgress);
  const updateMessage = useMonitorStore((s) => s.updateMessage);
  const updateSettings = useMonitorStore((s) => s.updateSettings);
  const resetSettings = useMonitorStore((s) => s.resetSettings);
  const checkForUpdates = useMonitorStore((s) => s.checkForUpdates);
  const installAvailableUpdate = useMonitorStore((s) => s.installAvailableUpdate);

  const [autoStart, setAutoStart] = useState(false);

  useEffect(() => {
    void getAutoStartIpc().then(setAutoStart);
  }, []);

  const handleAutoStart = async (enabled: boolean) => {
    setAutoStart(enabled);
    const actual = await setAutoStartIpc(enabled);
    setAutoStart(actual);
  };

  const checking = updateStatus === "checking";
  const installing =
    updateStatus === "downloading" || updateStatus === "installing";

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
          hint="Notify when an active run finishes"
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
          hint="Notify when an active run errors"
          control={
            <ToggleSwitch
              checked={settings.alertOnFailure}
              onCheckedChange={(v) => void updateSettings({ alertOnFailure: v })}
              ariaLabel="Alert on thread failure"
            />
          }
        />
        <SettingRow
          label="System banners"
          hint={platform === "macos" ? "macOS Notification Center" : "Windows toast notifications"}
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
          label="Subtle chimes"
          hint="Quiet synthesized tones on state changes"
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
          hint="Starts minimized to tray with the HUD visible"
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

      <SettingsGroup title="Updates & about">
        <SettingRow
          label="Automatic update checks"
          hint="Silently checks GitHub Releases on launch so new versions are one click away"
          control={
            <ToggleSwitch
              checked={settings.autoCheckUpdates}
              onCheckedChange={(v) => void updateSettings({ autoCheckUpdates: v })}
              ariaLabel="Toggle automatic update checks"
            />
          }
        />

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
              {availableUpdate ? (
                <button
                  type="button"
                  onClick={() => void installAvailableUpdate()}
                  disabled={installing}
                  className="pressable inline-flex items-center gap-1.5 rounded-md bg-[#f4f4f5] hover:bg-white px-3 py-1.5 text-[12px] font-medium text-[#101012] cursor-pointer disabled:opacity-60"
                >
                  {installing ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Download className="w-3.5 h-3.5" strokeWidth={1.8} />
                  )}
                  {installing ? "Updating…" : `Install v${availableUpdate.version}`}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void checkForUpdates({ silent: false })}
                  disabled={checking}
                  className="pressable inline-flex items-center gap-1.5 rounded-md border border-[rgba(255,255,255,0.10)] bg-[#1d1d21] hover:bg-[#27272a] px-3 py-1.5 text-[12px] font-medium text-[#f4f4f5] cursor-pointer disabled:opacity-50"
                >
                  {checking && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  Check updates
                </button>
              )}
              <button
                type="button"
                onClick={() => void resetSettings()}
                className="pressable rounded-md px-2.5 py-1.5 text-[12px] text-[#71717a] hover:text-[#f4f4f5] cursor-pointer"
              >
                Reset
              </button>
            </div>
          </div>

          {installing && updateProgress !== null && (
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#27272a]">
              <div
                className="h-full rounded-full bg-[#f4f4f5] transition-all duration-150"
                style={{ width: `${updateProgress}%` }}
              />
            </div>
          )}

          {updateMessage && (
            <div className="text-[12px] text-[#a1a1aa]">{updateMessage}</div>
          )}
        </div>
      </SettingsGroup>
    </div>
  );
};

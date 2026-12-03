import React, { useEffect, useState } from "react";
import { check } from "@tauri-apps/plugin-updater";
import { relaunch } from "@tauri-apps/plugin-process";
import { Loader2, Volume2 } from "lucide-react";
import {
  KeycapSequence,
  RangeSlider,
  SettingRow,
  SettingsGroup,
  ToggleSwitch,
} from "@/components/ui/Controls";
import { playAlertCue } from "@/lib/sound";
import { getAutoStartIpc, isTauriRuntime, setAutoStartIpc } from "@/lib/tauri";
import { useMonitorStore } from "@/stores/monitor-store";

export const AlertsTab: React.FC = () => {
  const settings = useMonitorStore((s) => s.settings);
  const snapshot = useMonitorStore((s) => s.snapshot);
  const appVersion = useMonitorStore((s) => s.appVersion);
  const platform = useMonitorStore((s) => s.platform);
  const updateSettings = useMonitorStore((s) => s.updateSettings);
  const resetSettings = useMonitorStore((s) => s.resetSettings);

  const [autoStart, setAutoStart] = useState(false);
  const [checking, setChecking] = useState(false);
  const [updateMsg, setUpdateMsg] = useState<string | null>(null);

  useEffect(() => {
    void getAutoStartIpc().then(setAutoStart);
  }, []);

  const handleAutoStart = async (enabled: boolean) => {
    setAutoStart(enabled);
    const actual = await setAutoStartIpc(enabled);
    setAutoStart(actual);
  };

  const handleCheckUpdates = async () => {
    if (!isTauriRuntime()) {
      setUpdateMsg("Updater runs in installed desktop builds");
      return;
    }
    setChecking(true);
    setUpdateMsg(null);
    try {
      const update = await check();
      if (!update) {
        setUpdateMsg(`Up to date (v${appVersion})`);
        return;
      }
      setUpdateMsg(`Installing v${update.version}…`);
      await update.downloadAndInstall();
      await relaunch();
    } catch (err) {
      setUpdateMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setChecking(false);
    }
  };

  return (
    <div className="space-y-6">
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
          <div className="px-4 py-3 space-y-3">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[13px]">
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

            <div className="flex items-center gap-2">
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
                  className="pressable inline-flex items-center gap-1.5 rounded-md border border-[rgba(255,255,255,0.08)] bg-[#1d1d21] hover:bg-[#27272a] px-2.5 py-1 text-[11.5px] font-medium text-[#d4d4d8] cursor-pointer"
                >
                  <Volume2 className="w-3 h-3 text-[#a1a1aa]" strokeWidth={1.6} />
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

      <SettingsGroup title="About">
        <div className="px-4 py-3 flex items-center justify-between gap-4">
          <div className="text-[12.5px] text-[#a1a1aa]">
            <span className="font-medium text-[#f4f4f5]">T3 Hearth</span>{" "}
            <span className="font-mono-num text-[#71717a]">v{appVersion}</span>
            {snapshot.serverVersion && (
              <span className="font-mono-num text-[#71717a]">
                {" · "}T3 Code v{snapshot.serverVersion}
              </span>
            )}
            <span className="text-[#71717a]"> · MIT</span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void handleCheckUpdates()}
              disabled={checking}
              className="pressable inline-flex items-center gap-1.5 rounded-md border border-[rgba(255,255,255,0.10)] bg-[#1d1d21] hover:bg-[#27272a] px-2.5 py-1 text-[11.5px] font-medium text-[#f4f4f5] cursor-pointer disabled:opacity-50"
            >
              {checking && <Loader2 className="w-3 h-3 animate-spin" />}
              Check updates
            </button>
            <button
              type="button"
              onClick={() => void resetSettings()}
              className="pressable rounded-md px-2 py-1 text-[11.5px] text-[#71717a] hover:text-[#f4f4f5] cursor-pointer"
            >
              Reset
            </button>
          </div>
        </div>
        {updateMsg && (
          <div className="px-4 py-2 text-[11.5px] text-[#a1a1aa]">{updateMsg}</div>
        )}
      </SettingsGroup>
    </div>
  );
};

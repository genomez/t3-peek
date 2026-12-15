import React from "react";
import { RangeSlider, SettingRow, SettingsGroup, ToggleSwitch } from "@/components/ui/Controls";
import { cn } from "@/lib/utils";
import { useMonitorStore } from "@/stores/monitor-store";

export const MetricsTab: React.FC = () => {
  const settings = useMonitorStore((s) => s.settings);
  const snapshot = useMonitorStore((s) => s.snapshot);
  const updateSettings = useMonitorStore((s) => s.updateSettings);
  const applyPreset = useMonitorStore((s) => s.applyPreset);

  return (
    <div className="space-y-7">
      {/* Essential vs Standard Presets */}
      <SettingsGroup title="Preset">
        <div className="grid grid-cols-2 gap-3 p-4">
          {(
            [
              {
                id: "essential",
                title: "Essential",
                desc: "RUN, NOW, and VM dots",
              },
              {
                id: "standard",
                title: "Standard",
                desc: "Adds provider limits and activity graph",
              },
            ] as const
          ).map((preset) => {
            const active = settings.hudPreset === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => void applyPreset(preset.id)}
                className={cn(
                  "pressable rounded-[10px] bg-[#1c1c20] p-3.5 text-left cursor-pointer transition-colors",
                  active
                    ? "ring-[1.5px] ring-[#f4f4f5] text-[#f4f4f5]"
                    : "ring-1 ring-[rgba(255,255,255,0.08)] text-[#a1a1aa] hover:text-[#f4f4f5] hover:ring-[rgba(255,255,255,0.16)]",
                )}
              >
                <div className="text-[13.5px] font-medium text-[#f4f4f5]">{preset.title}</div>
                <div className="text-[12px] text-[#71717a] mt-1 leading-relaxed">
                  {preset.desc}
                </div>
              </button>
            );
          })}
        </div>
      </SettingsGroup>

      <SettingsGroup
        title="Modules"
        action={
          !snapshot.serverOnline ? (
            <span className="font-mono-num text-[11.5px] text-[#71717a]">T3 Code offline</span>
          ) : undefined
        }
      >
        <SettingRow
          label="Working threads"
          control={
            <ToggleSwitch
              checked={settings.showWorkingPill}
              onCheckedChange={(v) =>
                void updateSettings({ showWorkingPill: v, hudPreset: "custom" })
              }
              ariaLabel="Toggle working threads"
            />
          }
        />
        <SettingRow
          label="Waiting for input"
          hint="Separate WAIT pill"
          control={
            <ToggleSwitch
              checked={settings.showAttentionPill}
              onCheckedChange={(v) =>
                void updateSettings({ showAttentionPill: v, hudPreset: "custom" })
              }
              ariaLabel="Toggle waiting for input"
            />
          }
        />
        <SettingRow
          label="Provider quota"
          hint="Click a gauge to view usage. Click the period or percentage to switch windows."
          control={
            <ToggleSwitch
              checked={settings.showProviderLimits}
              onCheckedChange={(v) =>
                void updateSettings({ showProviderLimits: v, hudPreset: "custom" })
              }
              ariaLabel="Show provider quota on the HUD"
            />
          }
        />
        <SettingRow
          label="Quota display"
          hint="Applies to the HUD and provider details"
          control={
            <fieldset className="inline-flex gap-0.5 rounded-lg border border-white/10 bg-[#1c1c1f] p-0.5">
              <legend className="sr-only">Quota display</legend>
              {([
                ["usage", "Usage"],
                ["remaining", "Remaining"],
              ] as const).map(([mode, label]) => (
                <label key={mode} className="cursor-pointer">
                  <input
                    type="radio"
                    name="provider-quota-mode"
                    value={mode}
                    checked={settings.providerQuotaMode === mode}
                    onChange={() => void updateSettings({ providerQuotaMode: mode })}
                    className="peer sr-only"
                  />
                  <span className="block rounded-md px-2.5 py-1 text-[12px] font-medium text-[#a1a1aa] hover:text-[#f4f4f5] peer-checked:bg-[#2e2f34] peer-checked:text-[#f4f4f5] peer-focus-visible:ring-2 peer-focus-visible:ring-white/40">
                    {label}
                  </span>
                </label>
              ))}
            </fieldset>
          }
        />
        <SettingRow
          label="Show usage pace marker"
          hint="Mark even usage on each ring when the duration and reset time are known. Remaining mode marks time left."
          control={
            <ToggleSwitch
              checked={settings.showQuotaPace}
              onCheckedChange={(v) => void updateSettings({ showQuotaPace: v })}
              ariaLabel="Show usage pace marker"
            />
          }
        />
        {settings.placementMode === "taskbar" && (
          <SettingRow
            label="Show quota label"
            hint="Show USED or LEFT beside the provider gauges in the dock."
            control={
              <ToggleSwitch
                checked={settings.showDockQuotaLabel}
                onCheckedChange={(v) => void updateSettings({ showDockQuotaLabel: v })}
                ariaLabel="Show quota label"
              />
            }
          />
        )}
        <SettingRow
          label="Active thread"
          hint="Rotates after 5 seconds or once a longer title finishes scrolling. Hover to pause."
          control={
            <ToggleSwitch
              checked={settings.showTickerPill}
              onCheckedChange={(v) =>
                void updateSettings({ showTickerPill: v, hudPreset: "custom" })
              }
              ariaLabel="Toggle active thread ticker"
            />
          }
        />
        {settings.showTickerPill && (
          <SettingRow
            label="Scroll long thread titles"
            control={
              <ToggleSwitch
                checked={settings.scrollThreadTitle}
                onCheckedChange={(v) => void updateSettings({ scrollThreadTitle: v })}
                ariaLabel="Toggle horizontal scrolling for long thread titles"
              />
            }
          />
        )}
        {settings.showTickerPill && (
          <SettingRow
            label="Keep width stable during rotation"
            hint="Reserve space for the widest active title, up to the usual width limit."
            control={
              <ToggleSwitch
                checked={settings.stableTickerWidth}
                onCheckedChange={(v) => void updateSettings({ stableTickerWidth: v })}
                ariaLabel="Keep width stable during rotation"
              />
            }
          />
        )}
        <SettingRow
          label="Activity graph"
          hint="Events per minute (2.5m window)"
          control={
            <ToggleSwitch
              checked={settings.showSparklinePill}
              onCheckedChange={(v) =>
                void updateSettings({ showSparklinePill: v, hudPreset: "custom" })
              }
              ariaLabel="Toggle activity graph"
            />
          }
        />
        <SettingRow
          label="Cloud VMs"
          hint="Status dot per connected VM"
          control={
            <ToggleSwitch
              checked={settings.showRemoteBadge}
              onCheckedChange={(v) =>
                void updateSettings({ showRemoteBadge: v, hudPreset: "custom" })
              }
              ariaLabel="Toggle cloud VM indicator"
            />
          }
        />
      </SettingsGroup>

      <SettingsGroup title="Polling">
        <div className="px-5 py-4 space-y-2.5">
          <div className="flex items-center justify-between text-[13.5px]">
            <span className="font-medium text-[#f4f4f5]">Refresh interval</span>
            <span className="font-mono-num text-[12px] text-[#a1a1aa]">
              {(settings.pollingIntervalMs / 1000).toFixed(1)}s
            </span>
          </div>
          <RangeSlider
            value={settings.pollingIntervalMs}
            min={500}
            max={5000}
            step={250}
            onValueChange={(v) => void updateSettings({ pollingIntervalMs: v })}
            ariaLabel="Refresh interval"
          />
        </div>
      </SettingsGroup>
    </div>
  );
};

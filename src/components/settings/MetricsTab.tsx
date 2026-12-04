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
      {/* Compact Essential vs Standard Presets */}
      <SettingsGroup
        title="HUD preset"
        action={
          settings.hudPreset === "custom" ? (
            <span className="text-[11.5px] text-[#71717a]">Custom modules</span>
          ) : undefined
        }
      >
        <div className="grid grid-cols-2 gap-3 p-4">
          {(
            [
              {
                id: "essential",
                title: "Essential",
                desc: "Compact taskbar bar — RUN, rotating NOW, and VM dots",
              },
              {
                id: "standard",
                title: "Standard",
                desc: "Full HUD — adds provider limit rings and the 2.5-min activity graph",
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
                <div className="text-[12px] text-[#71717a] mt-1.5 leading-relaxed">
                  {preset.desc}
                </div>
              </button>
            );
          })}
        </div>
      </SettingsGroup>

      <SettingsGroup
        title="HUD modules"
        action={
          <span className="font-mono-num text-[11.5px] text-[#71717a]">
            {snapshot.serverOnline
              ? `${snapshot.workingCount} running · ${snapshot.attentionCount} waiting · ${snapshot.completedTodayCount} today`
              : "T3 Code offline"}
          </span>
        }
      >
        <SettingRow
          label="Working threads"
          hint="Active count with per-thread segmented gauge (green running, amber waiting)"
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
          hint="Off by default — when hidden, waiting threads still show amber in RUN and NOW"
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
          label="Provider limits"
          hint="Circular rings per configured T3 Code provider — click any ring to toggle 5h / 7d"
          control={
            <ToggleSwitch
              checked={settings.showProviderLimits}
              onCheckedChange={(v) =>
                void updateSettings({ showProviderLimits: v, hudPreset: "custom" })
              }
              ariaLabel="Toggle provider limit rings"
            />
          }
        />
        <SettingRow
          label="Active thread"
          hint="Smoothly cycles through every running thread every 5s (hover to pause)"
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
            hint="Gently pans overflowing thread names horizontally so you can read the full title"
            control={
              <ToggleSwitch
                checked={settings.scrollThreadTitle}
                onCheckedChange={(v) => void updateSettings({ scrollThreadTitle: v })}
                ariaLabel="Toggle horizontal scrolling for long thread titles"
              />
            }
          />
        )}
        <SettingRow
          label="Activity graph"
          hint="Live 2.5-min waveform of tool calls, file edits & turn updates per minute"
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
          hint="One dot per VM — green connected, teal pulsing when running, yellow issue, red error"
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

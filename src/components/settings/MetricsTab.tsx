import React from "react";
import { RangeSlider, SettingRow, SettingsGroup, ToggleSwitch } from "@/components/ui/Controls";
import { useMonitorStore } from "@/stores/monitor-store";

export const MetricsTab: React.FC = () => {
  const settings = useMonitorStore((s) => s.settings);
  const snapshot = useMonitorStore((s) => s.snapshot);
  const updateSettings = useMonitorStore((s) => s.updateSettings);

  return (
    <div className="space-y-6">
      <SettingsGroup
        title="HUD modules"
        action={
          <span className="font-mono-num text-[11.5px] text-[#71717a]">
            {snapshot.serverOnline
              ? `${snapshot.workingCount} working · ${snapshot.attentionCount} waiting · ${snapshot.completedTodayCount} today`
              : "T3 Code offline"}
          </span>
        }
      >
        <SettingRow
          label="Working threads"
          hint="Active run count with progress gauge"
          control={
            <ToggleSwitch
              checked={settings.showWorkingPill}
              onCheckedChange={(v) => void updateSettings({ showWorkingPill: v })}
              ariaLabel="Toggle working threads"
            />
          }
        />
        <SettingRow
          label="Waiting for input"
          hint="Highlights approvals and pending questions"
          control={
            <ToggleSwitch
              checked={settings.showAttentionPill}
              onCheckedChange={(v) => void updateSettings({ showAttentionPill: v })}
              ariaLabel="Toggle waiting for input"
            />
          }
        />
        <SettingRow
          label="Subagents & workflows"
          hint="Running child agents and workflow steps"
          control={
            <ToggleSwitch
              checked={settings.showSubagentsPill}
              onCheckedChange={(v) => void updateSettings({ showSubagentsPill: v })}
              ariaLabel="Toggle subagents and workflows"
            />
          }
        />
        <SettingRow
          label="Active thread"
          hint="Current workspace name and elapsed timer"
          control={
            <ToggleSwitch
              checked={settings.showTickerPill}
              onCheckedChange={(v) => void updateSettings({ showTickerPill: v })}
              ariaLabel="Toggle active thread ticker"
            />
          }
        />
        <SettingRow
          label="Activity waveform"
          hint="Live cadence line of recent tool calls"
          control={
            <ToggleSwitch
              checked={settings.showSparklinePill}
              onCheckedChange={(v) => void updateSettings({ showSparklinePill: v })}
              ariaLabel="Toggle activity waveform"
            />
          }
        />
        <SettingRow
          label="Cloud VMs"
          hint="Linked environments and remote SSH hosts"
          control={
            <ToggleSwitch
              checked={settings.showRemoteBadge}
              onCheckedChange={(v) => void updateSettings({ showRemoteBadge: v })}
              ariaLabel="Toggle cloud VM indicator"
            />
          }
        />
      </SettingsGroup>

      <SettingsGroup title="Polling">
        <div className="px-4 py-3 space-y-2">
          <div className="flex items-center justify-between text-[13px]">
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

import React from "react";
import { RangeSlider, SectionCard, SettingRow, ToggleSwitch } from "@/components/ui/Controls";
import { useMonitorStore } from "@/stores/monitor-store";

export const MetricsTab: React.FC = () => {
  const settings = useMonitorStore((s) => s.settings);
  const snapshot = useMonitorStore((s) => s.snapshot);
  const updateSettings = useMonitorStore((s) => s.updateSettings);

  return (
    <div className="space-y-4">
      {/* Live telemetry summary strip */}
      <div className="grid grid-cols-4 gap-2.5">
        {[
          {
            label: "Working",
            value: snapshot.serverOnline ? snapshot.workingCount : "OFF",
            accent: snapshot.workingCount > 0 ? "text-emerald-400" : "text-white/80",
          },
          {
            label: "Needs Input",
            value: snapshot.attentionCount,
            accent: snapshot.attentionCount > 0 ? "text-amber-400" : "text-white/80",
          },
          {
            label: "Subagents",
            value: snapshot.subagentActiveCount + snapshot.workflowActiveCount,
            accent:
              snapshot.subagentActiveCount + snapshot.workflowActiveCount > 0
                ? "text-sky-400"
                : "text-white/80",
          },
          {
            label: "Done Today",
            value: snapshot.completedTodayCount,
            accent: "text-white/85",
          },
        ].map((stat) => (
          <div
            key={stat.label}
            className="rounded-xl border border-[rgba(255,248,238,0.08)] bg-[#141418] px-3.5 py-2.5 shadow-[0_1px_0_rgba(255,248,238,0.03)_inset]"
          >
            <div className="text-[10.5px] font-medium uppercase tracking-[0.07em] text-[#8d8980]">
              {stat.label}
            </div>
            <div className={`font-mono-num mt-1 text-[21px] font-semibold ${stat.accent}`}>
              {stat.value}
            </div>
          </div>
        ))}
      </div>

      <SectionCard
        title="HUD Pills"
        description="Choose which live T3 Code modules appear on your overlay capsule."
      >
        <SettingRow
          label="Working Threads (RUN)"
          hint="Live ring gauge and active working thread count plus server health."
          control={
            <ToggleSwitch
              checked={settings.showWorkingPill}
              onCheckedChange={(v) => void updateSettings({ showWorkingPill: v })}
              ariaLabel="Toggle Working Threads pill"
            />
          }
        />
        <SettingRow
          label="Needs Attention (ATTN)"
          hint="Highlights in amber whenever a thread awaits approval or user input."
          control={
            <ToggleSwitch
              checked={settings.showAttentionPill}
              onCheckedChange={(v) => void updateSettings({ showAttentionPill: v })}
              ariaLabel="Toggle Needs Attention pill"
            />
          }
        />
        <SettingRow
          label="Subagents & Workflows (SUB)"
          hint="Shows running subagent workers and active durable workflow runs."
          control={
            <ToggleSwitch
              checked={settings.showSubagentsPill}
              onCheckedChange={(v) => void updateSettings({ showSubagentsPill: v })}
              ariaLabel="Toggle Subagents pill"
            />
          }
        />
        <SettingRow
          label="Active Thread Ticker (ACTIVE)"
          hint="Displays the primary active or pending thread title with a live elapsed clock."
          control={
            <ToggleSwitch
              checked={settings.showTickerPill}
              onCheckedChange={(v) => void updateSettings({ showTickerPill: v })}
              ariaLabel="Toggle Active Thread Ticker pill"
            />
          }
        />
        <SettingRow
          label="Activity Sparkline (ACT)"
          hint="Cleanmeter-style live cadence graph of recent tool calls and turns per minute."
          control={
            <ToggleSwitch
              checked={settings.showSparklinePill}
              onCheckedChange={(v) => void updateSettings({ showSparklinePill: v })}
              ariaLabel="Toggle Activity Sparkline pill"
            />
          }
        />
        <SettingRow
          label="Cloud VM Indicator (VM)"
          hint="Shows reachable linked environments and active remote cloud VM threads."
          control={
            <ToggleSwitch
              checked={settings.showRemoteBadge}
              onCheckedChange={(v) => void updateSettings({ showRemoteBadge: v })}
              ariaLabel="Toggle Cloud VM pill"
            />
          }
        />
      </SectionCard>

      <SectionCard
        title="Telemetry Cadence"
        description="Local SQLite WAL reads are read-only and sub-millisecond."
      >
        <div className="space-y-2">
          <div className="flex items-center justify-between text-[12.5px]">
            <span className="text-white/85 font-medium">Local Refresh Interval</span>
            <span className="font-mono-num text-emerald-400">
              {(settings.pollingIntervalMs / 1000).toFixed(1)}s
            </span>
          </div>
          <RangeSlider
            value={settings.pollingIntervalMs}
            min={500}
            max={5000}
            step={250}
            onValueChange={(v) => void updateSettings({ pollingIntervalMs: v })}
            ariaLabel="Local Refresh Interval"
          />
        </div>
      </SectionCard>
    </div>
  );
};

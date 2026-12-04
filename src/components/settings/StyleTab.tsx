import React from "react";
import { ProgressBar, ProgressRing } from "@/components/overlay/MicroGauges";
import { RangeSlider, SettingRow, SettingsGroup, ToggleSwitch } from "@/components/ui/Controls";
import {
  PILL_FONT_STACKS,
  type GaugeStyle,
  type PillFont,
  type ScreenAnchor,
  type TaskbarSide,
} from "@/lib/types";
import { cn } from "@/lib/utils";
import { useMonitorStore } from "@/stores/monitor-store";

interface PositionPreset {
  anchor: ScreenAnchor;
  label: string;
  pipClass: string;
}

const POSITION_PRESETS: PositionPreset[] = [
  { anchor: "topLeft", label: "Top left", pipClass: "top-1 left-1" },
  { anchor: "topCenter", label: "Top center", pipClass: "top-1 left-1/2 -translate-x-1/2" },
  { anchor: "topRight", label: "Top right", pipClass: "top-1 right-1" },
  { anchor: "bottomLeft", label: "Bottom left", pipClass: "bottom-1 left-1" },
  { anchor: "bottomCenter", label: "Bottom center", pipClass: "bottom-1 left-1/2 -translate-x-1/2" },
  { anchor: "bottomRight", label: "Bottom right", pipClass: "bottom-1 right-1" },
];

export const StyleTab: React.FC = () => {
  const settings = useMonitorStore((s) => s.settings);
  const monitors = useMonitorStore((s) => s.monitors);
  const taskbarMetrics = useMonitorStore((s) => s.taskbarMetrics);
  const platform = useMonitorStore((s) => s.platform);
  const updateSettings = useMonitorStore((s) => s.updateSettings);
  const applyPreset = useMonitorStore((s) => s.applyPreset);

  const isTaskbar = settings.placementMode === "taskbar";

  return (
    <div className="space-y-7">
      {/* Placement & Position */}
      <SettingsGroup title="Placement">
        <SettingRow
          label={platform === "macos" ? "Dock below menu bar" : "Dock inside Windows taskbar"}
          hint={
            platform === "macos"
              ? "Compact capsule pinned right below the menu bar"
              : "Compact 36px capsule nestled beside your system tray"
          }
          control={
            <ToggleSwitch
              checked={isTaskbar}
              onCheckedChange={(v) =>
                void updateSettings({ placementMode: v ? "taskbar" : "floating" })
              }
              ariaLabel="Toggle taskbar dock mode"
            />
          }
        />

        {isTaskbar ? (
          <>
            <SettingRow
              label="Auto-fit taskbar space"
              hint={
                taskbarMetrics.detected
                  ? `~${taskbarMetrics.availableWidth}px free in slot — shrinks when idle and trims wide modules on tight taskbars`
                  : "Automatically trims wide modules and shrinks when idle to save taskbar space"
              }
              control={
                <ToggleSwitch
                  checked={settings.taskbarAutoFit}
                  onCheckedChange={(v) => void updateSettings({ taskbarAutoFit: v })}
                  ariaLabel="Toggle automatic taskbar space fitting"
                />
              }
            />

            {settings.hudPreset !== "essential" && (
              <div className="px-4 py-2.5 flex items-center justify-between gap-3 bg-[#131316]">
                <span className="text-[12px] text-[#a1a1aa]">
                  Tight on taskbar space? Use the compact Essential preset.
                </span>
                <button
                  type="button"
                  onClick={() => void applyPreset("essential")}
                  className="pressable shrink-0 rounded-md bg-[#27272a] hover:bg-[#323236] px-2.5 py-1 text-[11.5px] font-medium text-[#f4f4f5] cursor-pointer"
                >
                  Use Essential
                </button>
              </div>
            )}

            <div className="px-4 py-3.5 space-y-4">
              <div className="flex items-center justify-between gap-4">
                <span className="text-[13px] font-medium text-[#f4f4f5]">Taskbar slot</span>
                <div className="inline-flex rounded-lg bg-[#101012] p-0.5 border border-[rgba(255,255,255,0.08)]">
                  {(
                    [
                      ["leftOfTray", "Left of tray"],
                      ["centerRight", "Center right"],
                      ["leftEdge", "Left edge"],
                    ] as [TaskbarSide, string][]
                  ).map(([side, label]) => {
                    const active = settings.taskbarSide === side;
                    return (
                      <button
                        key={side}
                        type="button"
                        onClick={() => void updateSettings({ taskbarSide: side })}
                        className={cn(
                          "pressable rounded-[6px] px-2.5 py-1 text-[12px] font-medium cursor-pointer transition-colors",
                          active ? "bg-[#27272a] text-[#f4f4f5]" : "text-[#71717a] hover:text-[#d4d4d8]",
                        )}
                      >
                        {label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[13px]">
                  <span className="font-medium text-[#f4f4f5]">Horizontal offset</span>
                  <span className="font-mono-num text-[12px] text-[#a1a1aa]">
                    {settings.taskbarOffsetX}px
                  </span>
                </div>
                <RangeSlider
                  value={settings.taskbarOffsetX}
                  min={-240}
                  max={240}
                  step={4}
                  onValueChange={(v) => void updateSettings({ taskbarOffsetX: v })}
                  ariaLabel="Taskbar horizontal offset"
                />
              </div>
            </div>
          </>
        ) : (
          <div className="px-4 py-4 space-y-4">
            {/* Cleanmeter-inspired 3x2 visual screen position tiles */}
            <div className="grid grid-cols-3 gap-2.5">
              {POSITION_PRESETS.map((p) => {
                const selected = settings.anchor === p.anchor;
                return (
                  <button
                    key={p.anchor}
                    type="button"
                    onClick={() => void updateSettings({ anchor: p.anchor })}
                    className={cn(
                      "pressable flex items-center gap-2.5 rounded-[9px] bg-[#1c1c20] p-2 text-left cursor-pointer transition-colors",
                      selected
                        ? "ring-[1.5px] ring-[#f4f4f5] text-[#f4f4f5]"
                        : "ring-1 ring-[rgba(255,255,255,0.08)] text-[#a1a1aa] hover:text-[#f4f4f5] hover:ring-[rgba(255,255,255,0.16)]",
                    )}
                  >
                    <div className="relative h-6 w-9 shrink-0 rounded-[4px] bg-[#101012] border border-[rgba(255,255,255,0.08)]">
                      <span
                        className={cn(
                          "absolute h-[4px] w-3.5 rounded-full",
                          p.pipClass,
                          selected ? "bg-[#f4f4f5]" : "bg-[#52525b]",
                        )}
                      />
                    </div>
                    <span className="text-[12px] font-medium truncate">{p.label}</span>
                  </button>
                );
              })}
            </div>

            {/* Cleanmeter-inspired Horizontal vs Vertical orientation cards */}
            <div className="grid grid-cols-2 gap-2.5">
              {(
                [
                  ["horizontal", "Horizontal"],
                  ["vertical", "Vertical"],
                ] as const
              ).map(([orient, label]) => {
                const selected = settings.orientation === orient;
                return (
                  <button
                    key={orient}
                    type="button"
                    onClick={() => void updateSettings({ orientation: orient })}
                    className={cn(
                      "pressable flex flex-col overflow-hidden rounded-[10px] bg-[#1c1c20] text-left cursor-pointer",
                      selected
                        ? "ring-[1.5px] ring-[#f4f4f5]"
                        : "ring-1 ring-[rgba(255,255,255,0.08)] hover:ring-[rgba(255,255,255,0.16)]",
                    )}
                  >
                    <div className="h-[74px] w-full bg-[#111114] flex items-center justify-center p-3">
                      {orient === "horizontal" ? (
                        <div className="flex items-center gap-1 rounded-full bg-[#1e1e22] border border-white/[0.08] p-1">
                          <span className="flex items-center gap-1.5 rounded-full bg-black/50 px-2 py-0.5 text-[9.5px] font-mono-num text-[#f4f4f5]">
                            <span className="text-white/55">RUN</span>2
                          </span>
                          <span className="flex items-center gap-1.5 rounded-full bg-black/50 px-2 py-0.5 text-[9.5px] font-mono-num text-[#f4f4f5]">
                            <span className="text-white/55">WAIT</span>1
                          </span>
                        </div>
                      ) : (
                        <div className="flex flex-col gap-1 rounded-[8px] bg-[#1e1e22] border border-white/[0.08] p-1 w-[84px]">
                          <span className="flex items-center justify-between rounded-[5px] bg-black/50 px-2 py-0.5 text-[9px] font-mono-num text-[#f4f4f5]">
                            <span className="text-white/55">RUN</span>2
                          </span>
                          <span className="flex items-center justify-between rounded-[5px] bg-black/50 px-2 py-0.5 text-[9px] font-mono-num text-[#f4f4f5]">
                            <span className="text-white/55">WAIT</span>1
                          </span>
                        </div>
                      )}
                    </div>
                    <div className="px-3 py-2 text-[12.5px] font-medium text-[#f4f4f5]">
                      {label}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {monitors.length > 0 && (
          <SettingRow
            label="Display"
            control={
              <select
                value={settings.monitorIndex}
                onChange={(e) => void updateSettings({ monitorIndex: Number(e.target.value) })}
                className="rounded-lg border border-[rgba(255,255,255,0.10)] bg-[#101012] px-2.5 py-1.5 text-[12px] text-[#f4f4f5] focus:outline-none focus:border-white/30"
              >
                {monitors.map((m) => (
                  <option key={m.index} value={m.index}>
                    {m.isPrimary
                      ? `Primary (${m.width}×${m.height})`
                      : `Display ${m.index + 1} (${m.width}×${m.height})`}
                  </option>
                ))}
              </select>
            }
          />
        )}
      </SettingsGroup>

      {/* Theme & Gauge */}
      <SettingsGroup title="Style">
        <div className="px-5 py-4 space-y-4">
          <div className="grid grid-cols-2 gap-3">
            {(
              [
                ["dark", "Dark"],
                ["light", "Light"],
              ] as const
            ).map(([mode, label]) => {
              const selected = settings.themeMode === mode;
              return (
                <button
                  key={mode}
                  type="button"
                  onClick={() => void updateSettings({ themeMode: mode })}
                  className={cn(
                    "pressable flex items-center justify-between rounded-[10px] bg-[#1c1c20] px-3.5 py-2.5 cursor-pointer",
                    selected
                      ? "ring-[1.5px] ring-[#f4f4f5] text-[#f4f4f5]"
                      : "ring-1 ring-[rgba(255,255,255,0.08)] text-[#a1a1aa] hover:text-[#f4f4f5]",
                  )}
                >
                  <span className="text-[13px] font-medium">{label}</span>
                  <span
                    className={cn(
                      "h-4 w-8 rounded-full border",
                      mode === "dark"
                        ? "bg-[#141417] border-white/15"
                        : "bg-[#f4f4f5] border-black/15",
                    )}
                  />
                </button>
              );
            })}
          </div>

          <div className="space-y-2">
            <div className="grid grid-cols-3 gap-2.5">
              {(
                [
                  ["ring", "Ring"],
                  ["bar", "Bar"],
                  ["minimal", "Dot"],
                ] as [GaugeStyle, string][]
              ).map(([style, label]) => {
                const selected = settings.gaugeStyle === style;
                return (
                  <button
                    key={style}
                    type="button"
                    onClick={() => void updateSettings({ gaugeStyle: style })}
                    className={cn(
                      "pressable flex items-center justify-center gap-2 rounded-[10px] bg-[#1c1c20] py-2.5 px-2.5 cursor-pointer",
                      selected
                        ? "ring-[1.5px] ring-[#f4f4f5] text-[#f4f4f5]"
                        : "ring-1 ring-[rgba(255,255,255,0.08)] text-[#a1a1aa] hover:text-[#f4f4f5]",
                    )}
                  >
                    {style === "ring" && (
                      <ProgressRing
                        runningCount={2}
                        waitingCount={1}
                        size={14}
                        runningColor="#22c55e"
                        waitingColor="#eab308"
                        trackColor="rgba(255,255,255,0.14)"
                      />
                    )}
                    {style === "bar" && (
                      <ProgressBar
                        runningCount={2}
                        waitingCount={1}
                        width={22}
                        height={4}
                        runningColor="#22c55e"
                        waitingColor="#eab308"
                        trackColor="rgba(255,255,255,0.14)"
                      />
                    )}
                    {style === "minimal" && (
                      <span className="h-2 w-2 rounded-full bg-[#22c55e] shrink-0" />
                    )}
                    <span className="text-[12.5px] font-medium">{label}</span>
                  </button>
                );
              })}
            </div>
            <p className="text-[11.5px] text-[#71717a] leading-relaxed">
              Each segment represents 1 active thread — green for running, amber for waiting.
            </p>
          </div>
        </div>

        <div className="px-5 py-4 space-y-2">
          <div className="flex items-center justify-between text-[13.5px]">
            <span className="font-medium text-[#f4f4f5]">Pill opacity</span>
            <span className="font-mono-num text-[12px] text-[#a1a1aa]">
              {Math.round(settings.pillOpacity * 100)}%
            </span>
          </div>
          <RangeSlider
            value={Math.round(settings.pillOpacity * 100)}
            min={15}
            max={95}
            step={5}
            onValueChange={(v) => void updateSettings({ pillOpacity: v / 100 })}
            ariaLabel="Pill opacity"
          />
        </div>

        <SettingRow
          label="Drop shadow"
          hint="Subtle pill-shaped shadow behind floating HUD (disabled when docked)"
          control={
            <ToggleSwitch
              checked={settings.pillShadow}
              onCheckedChange={(v) => void updateSettings({ pillShadow: v })}
              ariaLabel="Toggle pill drop shadow"
            />
          }
        />

        <SettingRow
          label="Backdrop blur"
          hint="Frosted translucency on the thread drawer and preview"
          control={
            <ToggleSwitch
              checked={settings.backdropBlur}
              onCheckedChange={(v) => void updateSettings({ backdropBlur: v })}
              ariaLabel="Toggle backdrop blur"
            />
          }
        />

        <SettingRow
          label="Click-through lock"
          hint="Pass mouse clicks straight through the HUD"
          control={
            <ToggleSwitch
              checked={settings.clickThroughLocked}
              onCheckedChange={(v) => void updateSettings({ clickThroughLocked: v })}
              ariaLabel="Toggle click-through lock"
            />
          }
        />
      </SettingsGroup>

      {/* Typography — Bundled Fonts + Label/Value Sizing */}
      <SettingsGroup title="Typography">
        <div className="px-5 py-4 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-[13.5px] font-medium text-[#f4f4f5]">Pill typeface</span>
            <span className="text-[11.5px] text-[#71717a]">Bundled offline</span>
          </div>
          <div className="grid grid-cols-3 gap-2.5">
            {(Object.keys(PILL_FONT_STACKS) as PillFont[]).map((fontKey) => {
              const meta = PILL_FONT_STACKS[fontKey];
              const selected = settings.pillFont === fontKey;
              return (
                <button
                  key={fontKey}
                  type="button"
                  onClick={() => void updateSettings({ pillFont: fontKey })}
                  className={cn(
                    "pressable flex flex-col items-start rounded-[10px] bg-[#1c1c20] px-3 py-2.5 text-left cursor-pointer",
                    selected
                      ? "ring-[1.5px] ring-[#f4f4f5] text-[#f4f4f5]"
                      : "ring-1 ring-[rgba(255,255,255,0.08)] text-[#a1a1aa] hover:text-[#f4f4f5] hover:ring-[rgba(255,255,255,0.16)]",
                  )}
                >
                  <span
                    className="text-[13px] font-medium leading-tight truncate w-full"
                    style={{ fontFamily: meta.family }}
                  >
                    {meta.label}
                  </span>
                  <span
                    className="text-[10.5px] text-[#71717a] mt-0.5 tabular-nums"
                    style={{ fontFamily: meta.family }}
                  >
                    RUN 2 · NOW
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="px-5 py-4 grid grid-cols-2 gap-6">
          <div className="space-y-2">
            <div className="flex items-center justify-between text-[13px]">
              <span className="font-medium text-[#e4e4e7]">Label size</span>
              <span className="font-mono-num text-[12px] text-[#a1a1aa]">
                {settings.labelFontSize}px
              </span>
            </div>
            <RangeSlider
              value={settings.labelFontSize}
              min={9}
              max={15}
              step={1}
              onValueChange={(v) => void updateSettings({ labelFontSize: v })}
              ariaLabel="Label size"
            />
          </div>
          <div className="space-y-2">
            <div className="flex items-center justify-between text-[13px]">
              <span className="font-medium text-[#e4e4e7]">Value size</span>
              <span className="font-mono-num text-[12px] text-[#a1a1aa]">
                {settings.valueFontSize}px
              </span>
            </div>
            <RangeSlider
              value={settings.valueFontSize}
              min={11}
              max={20}
              step={1}
              onValueChange={(v) => void updateSettings({ valueFontSize: v })}
              ariaLabel="Value size"
            />
          </div>
        </div>
      </SettingsGroup>
    </div>
  );
};

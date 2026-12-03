import React from "react";
import {
  AlignHorizontalJustifyCenter,
  AlignVerticalJustifyCenter,
  Lock,
  Monitor,
  Moon,
  PanelBottom,
  Sun,
} from "lucide-react";
import { ProgressBar, ProgressRing } from "@/components/overlay/MicroGauges";
import { RangeSlider, SectionCard, SettingRow, ToggleSwitch } from "@/components/ui/Controls";
import type { GaugeStyle, ScreenAnchor, TaskbarSide } from "@/lib/types";
import { cn } from "@/lib/utils";
import { useMonitorStore } from "@/stores/monitor-store";

const ANCHOR_GRID: (ScreenAnchor | null)[] = [
  "topLeft",
  "topCenter",
  "topRight",
  "middleLeft",
  null,
  "middleRight",
  "bottomLeft",
  "bottomCenter",
  "bottomRight",
];

const ANCHOR_LABELS: Record<ScreenAnchor, string> = {
  topLeft: "Top Left",
  topCenter: "Top Center",
  topRight: "Top Right",
  middleLeft: "Mid Left",
  middleRight: "Mid Right",
  bottomLeft: "Bottom Left",
  bottomCenter: "Bottom Center",
  bottomRight: "Bottom Right",
};

export const StyleTab: React.FC = () => {
  const settings = useMonitorStore((s) => s.settings);
  const monitors = useMonitorStore((s) => s.monitors);
  const platform = useMonitorStore((s) => s.platform);
  const updateSettings = useMonitorStore((s) => s.updateSettings);

  return (
    <div className="space-y-4">
      <SectionCard
        title="Placement Mode"
        description="Float cleanly over your workspace or dock directly into the taskbar."
      >
        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={() => void updateSettings({ placementMode: "floating" })}
            className={cn(
              "pressable flex items-start gap-3 rounded-xl border p-3 text-left transition-colors cursor-pointer",
              settings.placementMode === "floating"
                ? "border-emerald-400/50 bg-emerald-500/[0.08]"
                : "border-white/[0.08] bg-white/[0.02] hover:bg-white/[0.04]",
            )}
          >
            <Monitor
              className={cn(
                "w-4 h-4 mt-0.5 shrink-0",
                settings.placementMode === "floating" ? "text-emerald-400" : "text-white/50",
              )}
            />
            <div>
              <div className="text-[13px] font-semibold text-white/95">Floating Overlay</div>
              <div className="text-[11.5px] text-white/50 mt-0.5">
                Always-on-top frosted pill anchored to any screen edge.
              </div>
            </div>
          </button>

          <button
            type="button"
            onClick={() => void updateSettings({ placementMode: "taskbar" })}
            className={cn(
              "pressable flex items-start gap-3 rounded-xl border p-3 text-left transition-colors cursor-pointer",
              settings.placementMode === "taskbar"
                ? "border-emerald-400/50 bg-emerald-500/[0.08]"
                : "border-white/[0.08] bg-white/[0.02] hover:bg-white/[0.04]",
            )}
          >
            <PanelBottom
              className={cn(
                "w-4 h-4 mt-0.5 shrink-0",
                settings.placementMode === "taskbar" ? "text-emerald-400" : "text-white/50",
              )}
            />
            <div>
              <div className="text-[13px] font-semibold text-white/95">
                {platform === "macos" ? "Menu Bar Dock" : "Windows Taskbar Dock"}
              </div>
              <div className="text-[11.5px] text-white/50 mt-0.5">
                {platform === "macos"
                  ? "Compact capsule right under the menu bar + live menu bar title."
                  : "Compact 36px meter docked natively inside your Windows taskbar."}
              </div>
            </div>
          </button>
        </div>

        {settings.placementMode === "taskbar" ? (
          <div className="space-y-3 pt-1">
            <div>
              <div className="text-[12px] font-medium text-white/75 mb-2">Taskbar Slot</div>
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    ["leftOfTray", "Left of Tray"],
                    ["centerRight", "Center Right"],
                    ["leftEdge", "Left Edge"],
                  ] as [TaskbarSide, string][]
                ).map(([side, label]) => (
                  <button
                    key={side}
                    type="button"
                    onClick={() => void updateSettings({ taskbarSide: side })}
                    className={cn(
                      "pressable rounded-lg border px-2.5 py-2 text-[12px] font-medium cursor-pointer",
                      settings.taskbarSide === side
                        ? "border-emerald-400/50 bg-emerald-500/12 text-emerald-300"
                        : "border-white/[0.08] bg-white/[0.02] text-white/65 hover:text-white",
                    )}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[12px]">
                <span className="text-white/75 font-medium">Horizontal Fine-Tune Offset</span>
                <span className="font-mono-num text-emerald-400">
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
        ) : (
          <div className="grid grid-cols-2 gap-4 pt-1">
            {/* 8-Point Screen Anchor Grid */}
            <div>
              <div className="text-[12px] font-medium text-white/75 mb-2">Screen Position</div>
              <div className="grid grid-cols-3 gap-1.5 rounded-xl border border-white/[0.08] bg-[#0c0d11] p-2">
                {ANCHOR_GRID.map((anchor, idx) =>
                  anchor ? (
                    <button
                      key={anchor}
                      type="button"
                      onClick={() => void updateSettings({ anchor })}
                      title={ANCHOR_LABELS[anchor]}
                      className={cn(
                        "pressable h-8 rounded-lg border text-[10px] font-medium transition-colors cursor-pointer",
                        settings.anchor === anchor
                          ? "border-emerald-400/60 bg-emerald-500/20 text-emerald-200"
                          : "border-white/[0.06] bg-white/[0.02] text-white/45 hover:text-white/80 hover:bg-white/[0.05]",
                      )}
                    >
                      {ANCHOR_LABELS[anchor].split(" ").map((w) => w[0]).join("")}
                    </button>
                  ) : (
                    <div
                      key={`center-${idx}`}
                      className="h-8 rounded-lg border border-dashed border-white/[0.06] flex items-center justify-center text-[9px] text-white/20"
                    >
                      HUD
                    </div>
                  ),
                )}
              </div>
            </div>

            {/* Orientation + Monitor */}
            <div className="space-y-3">
              <div>
                <div className="text-[12px] font-medium text-white/75 mb-2">Orientation</div>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => void updateSettings({ orientation: "horizontal" })}
                    className={cn(
                      "pressable flex flex-col items-center gap-1 rounded-xl border py-2.5 text-[11.5px] font-medium cursor-pointer",
                      settings.orientation === "horizontal"
                        ? "border-emerald-400/50 bg-emerald-500/12 text-emerald-300"
                        : "border-white/[0.08] bg-white/[0.02] text-white/60 hover:text-white",
                    )}
                  >
                    <AlignHorizontalJustifyCenter className="w-4 h-4" />
                    Horizontal
                  </button>
                  <button
                    type="button"
                    onClick={() => void updateSettings({ orientation: "vertical" })}
                    className={cn(
                      "pressable flex flex-col items-center gap-1 rounded-xl border py-2.5 text-[11.5px] font-medium cursor-pointer",
                      settings.orientation === "vertical"
                        ? "border-emerald-400/50 bg-emerald-500/12 text-emerald-300"
                        : "border-white/[0.08] bg-white/[0.02] text-white/60 hover:text-white",
                    )}
                  >
                    <AlignVerticalJustifyCenter className="w-4 h-4" />
                    Vertical
                  </button>
                </div>
              </div>

              {monitors.length > 0 && (
                <div>
                  <div className="text-[12px] font-medium text-white/75 mb-1.5">Display</div>
                  <select
                    value={settings.monitorIndex}
                    onChange={(e) =>
                      void updateSettings({ monitorIndex: Number(e.target.value) })
                    }
                    className="w-full rounded-lg border border-white/[0.10] bg-[#0d0f14] px-2.5 py-2 text-[12px] text-white/90 focus:outline-none focus:border-emerald-400/60"
                  >
                    {monitors.map((m) => (
                      <option key={m.index} value={m.index}>
                        {m.isPrimary ? `Primary — ${m.width}×${m.height}` : `Display ${m.index + 1} — ${m.width}×${m.height}`}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>
          </div>
        )}
      </SectionCard>

      <SectionCard
        title="Visual Style"
        description="Dial in the frosted capsule contrast, translucency, and typography scale."
      >
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => void updateSettings({ themeMode: "dark" })}
            className={cn(
              "pressable flex items-center justify-center gap-2 rounded-xl border py-2 text-[12.5px] font-medium cursor-pointer",
              settings.themeMode === "dark"
                ? "border-emerald-400/50 bg-emerald-500/12 text-emerald-300"
                : "border-white/[0.08] bg-white/[0.02] text-white/65 hover:text-white",
            )}
          >
            <Moon className="w-3.5 h-3.5" />
            Dark Frosted
          </button>
          <button
            type="button"
            onClick={() => void updateSettings({ themeMode: "light" })}
            className={cn(
              "pressable flex items-center justify-center gap-2 rounded-xl border py-2 text-[12.5px] font-medium cursor-pointer",
              settings.themeMode === "light"
                ? "border-emerald-400/50 bg-emerald-500/12 text-emerald-300"
                : "border-white/[0.08] bg-white/[0.02] text-white/65 hover:text-white",
            )}
          >
            <Sun className="w-3.5 h-3.5" />
            Paper Light
          </button>
        </div>

        {/* Cleanmeter-inspired Gauge Style Picker */}
        <div className="pt-1">
          <div className="text-[12px] font-medium text-[#d6d1c7] mb-2">Gauge Style</div>
          <div className="grid grid-cols-3 gap-2">
            {(
              [
                ["ring", "Progress Ring"],
                ["bar", "Progress Bar"],
                ["minimal", "Numbers Only"],
              ] as [GaugeStyle, string][]
            ).map(([style, label]) => {
              const active = settings.gaugeStyle === style;
              return (
                <button
                  key={style}
                  type="button"
                  onClick={() => void updateSettings({ gaugeStyle: style })}
                  className={cn(
                    "pressable flex flex-col items-center justify-center gap-2 rounded-xl border py-2.5 px-2 cursor-pointer transition-colors",
                    active
                      ? "border-emerald-400/50 bg-emerald-500/12 text-emerald-200"
                      : "border-white/[0.08] bg-white/[0.02] text-white/65 hover:text-white hover:bg-white/[0.04]",
                  )}
                >
                  <div className="h-5 flex items-center justify-center gap-1.5">
                    {style === "ring" && (
                      <ProgressRing
                        ratio={0.72}
                        size={16}
                        strokeColor="#34d399"
                        trackColor="rgba(255,255,255,0.14)"
                      />
                    )}
                    {style === "bar" && (
                      <ProgressBar
                        ratio={0.72}
                        width={26}
                        height={5}
                        fillColor="#34d399"
                        trackColor="rgba(255,255,255,0.14)"
                      />
                    )}
                    <span className="font-mono-num text-[12px] font-semibold">2</span>
                  </div>
                  <span className="text-[11px] font-medium">{label}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="space-y-1.5 pt-1">
          <div className="flex items-center justify-between text-[12.5px]">
            <span className="text-white/85 font-medium">Sub-Pill Opacity</span>
            <span className="font-mono-num text-emerald-400">
              {Math.round(settings.pillOpacity * 100)}%
            </span>
          </div>
          <RangeSlider
            value={Math.round(settings.pillOpacity * 100)}
            min={15}
            max={95}
            step={5}
            onValueChange={(v) => void updateSettings({ pillOpacity: v / 100 })}
            ariaLabel="Sub-pill opacity"
          />
        </div>

        <div className="grid grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[12px]">
              <span className="text-white/80 font-medium">Label Size</span>
              <span className="font-mono-num text-white/60">{settings.labelFontSize}px</span>
            </div>
            <RangeSlider
              value={settings.labelFontSize}
              min={9}
              max={15}
              step={1}
              onValueChange={(v) => void updateSettings({ labelFontSize: v })}
              ariaLabel="Label font size"
            />
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[12px]">
              <span className="text-white/80 font-medium">Value Size</span>
              <span className="font-mono-num text-white/60">{settings.valueFontSize}px</span>
            </div>
            <RangeSlider
              value={settings.valueFontSize}
              min={11}
              max={20}
              step={1}
              onValueChange={(v) => void updateSettings({ valueFontSize: v })}
              ariaLabel="Value font size"
            />
          </div>
        </div>

        <SettingRow
          label="Frosted Backdrop Blur"
          hint="Soft glass blur behind the outer capsule and thread drawer."
          control={
            <ToggleSwitch
              checked={settings.backdropBlur}
              onCheckedChange={(v) => void updateSettings({ backdropBlur: v })}
              ariaLabel="Toggle frosted backdrop blur"
            />
          }
        />

        <SettingRow
          label="Click-Through Lock Mode"
          hint="Ignore mouse events on the HUD so clicks pass through to windows underneath."
          control={
            <div className="flex items-center gap-2">
              <Lock className="w-3.5 h-3.5 text-white/40" />
              <ToggleSwitch
                checked={settings.clickThroughLocked}
                onCheckedChange={(v) => void updateSettings({ clickThroughLocked: v })}
                ariaLabel="Toggle click-through lock mode"
              />
            </div>
          }
        />
      </SectionCard>
    </div>
  );
};

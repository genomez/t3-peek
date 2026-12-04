import React from "react";
import * as SliderPrimitive from "@radix-ui/react-slider";
import * as SwitchPrimitive from "@radix-ui/react-switch";
import { cn } from "@/lib/utils";

interface ToggleSwitchProps {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  disabled?: boolean;
  ariaLabel?: string;
}

export const ToggleSwitch: React.FC<ToggleSwitchProps> = ({
  checked,
  onCheckedChange,
  disabled,
  ariaLabel,
}) => (
  <SwitchPrimitive.Root
    checked={checked}
    onCheckedChange={onCheckedChange}
    disabled={disabled}
    aria-label={ariaLabel}
    className={cn(
      "pressable relative inline-flex h-[20px] w-[36px] shrink-0 cursor-pointer items-center rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/30 disabled:opacity-40 disabled:cursor-not-allowed",
      checked ? "bg-[#f4f4f5]" : "bg-[#27272a]",
    )}
  >
    <SwitchPrimitive.Thumb
      className={cn(
        "pointer-events-none block h-[14px] w-[14px] rounded-full transition-transform duration-150",
        checked
          ? "translate-x-[19px] bg-[#101012]"
          : "translate-x-[3px] bg-[#a1a1aa]",
      )}
    />
  </SwitchPrimitive.Root>
);

interface RangeSliderProps {
  value: number;
  min: number;
  max: number;
  step?: number;
  onValueChange: (val: number) => void;
  ariaLabel?: string;
}

export const RangeSlider: React.FC<RangeSliderProps> = ({
  value,
  min,
  max,
  step = 1,
  onValueChange,
  ariaLabel,
}) => (
  <SliderPrimitive.Root
    value={[value]}
    min={min}
    max={max}
    step={step}
    aria-label={ariaLabel}
    onValueChange={([v]) => {
      if (typeof v === "number") onValueChange(v);
    }}
    className="relative flex w-full touch-none select-none items-center h-5"
  >
    <SliderPrimitive.Track className="relative h-[4px] w-full grow overflow-hidden rounded-full bg-[#27272a]">
      <SliderPrimitive.Range className="absolute h-full bg-[#e4e4e7]" />
    </SliderPrimitive.Track>
    <SliderPrimitive.Thumb className="block h-3.5 w-3.5 rounded-full bg-[#f4f4f5] shadow-sm transition-transform hover:scale-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40 cursor-pointer" />
  </SliderPrimitive.Root>
);

interface SettingsGroupProps {
  title?: string;
  action?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}

export const SettingsGroup: React.FC<SettingsGroupProps> = ({
  title,
  action,
  children,
  className,
}) => (
  <section className={cn("space-y-2.5", className)}>
    {(title || action) && (
      <div className="flex items-center justify-between px-1">
        {title ? (
          <h2 className="font-display text-[13px] font-medium text-[#a1a1aa]">
            {title}
          </h2>
        ) : (
          <span />
        )}
        {action}
      </div>
    )}
    <div className="rounded-[14px] border border-[rgba(255,255,255,0.08)] bg-[#161619] divide-y divide-[rgba(255,255,255,0.06)] overflow-hidden">
      {children}
    </div>
  </section>
);

interface SettingRowProps {
  label: string;
  hint?: string;
  control: React.ReactNode;
}

export const SettingRow: React.FC<SettingRowProps> = ({ label, hint, control }) => (
  <div className="flex items-center justify-between gap-6 px-5 py-3.5">
    <div className="min-w-0">
      <div className="text-[13.5px] font-medium text-[#f4f4f5] leading-snug">{label}</div>
      {hint && <div className="text-[12px] text-[#71717a] mt-1 leading-relaxed">{hint}</div>}
    </div>
    <div className="shrink-0">{control}</div>
  </div>
);

interface KeycapSequenceProps {
  shortcut: string;
  platform: string;
}

export const KeycapSequence: React.FC<KeycapSequenceProps> = ({ shortcut, platform }) => {
  const isMac = platform === "macos";
  const parts = shortcut.split("+").map((part) => {
    if (part === "CommandOrControl") return isMac ? "⌘" : "Ctrl";
    if (part === "Shift") return isMac ? "⇧" : "Shift";
    if (part === "Alt") return isMac ? "⌥" : "Alt";
    return part;
  });

  return (
    <span className="inline-flex items-center gap-1">
      {parts.map((key) => (
        <kbd key={key} className="kbd-cap">
          {key}
        </kbd>
      ))}
    </span>
  );
};

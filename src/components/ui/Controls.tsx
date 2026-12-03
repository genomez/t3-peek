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
      "pressable relative inline-flex h-[22px] w-[38px] shrink-0 cursor-pointer items-center rounded-full border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400/50 disabled:opacity-40 disabled:cursor-not-allowed",
      checked
        ? "bg-emerald-500 border-emerald-400/40"
        : "bg-white/[0.08] border-white/[0.12]",
    )}
  >
    <SwitchPrimitive.Thumb
      className={cn(
        "pointer-events-none block h-[16px] w-[16px] rounded-full bg-white shadow-sm transition-transform duration-150",
        checked ? "translate-x-[18px]" : "translate-x-[2px]",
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
    <SliderPrimitive.Track className="relative h-[5px] w-full grow overflow-hidden rounded-full bg-white/[0.10]">
      <SliderPrimitive.Range className="absolute h-full bg-emerald-400" />
    </SliderPrimitive.Track>
    <SliderPrimitive.Thumb className="block h-4 w-4 rounded-full border border-emerald-300/60 bg-white shadow transition-transform hover:scale-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400/60 cursor-pointer" />
  </SliderPrimitive.Root>
);

interface SectionCardProps {
  title: string;
  description?: string;
  action?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}

export const SectionCard: React.FC<SectionCardProps> = ({
  title,
  description,
  action,
  children,
  className,
}) => (
  <section
    className={cn(
      "rounded-2xl border border-[rgba(255,248,238,0.08)] bg-[#141418] p-4 shadow-[0_1px_0_rgba(255,248,238,0.03)_inset]",
      className,
    )}
  >
    <div className="flex items-start justify-between gap-3 mb-3.5">
      <div>
        <h3 className="font-display text-[14px] font-semibold text-[#f5f2eb]">
          {title}
        </h3>
        {description && (
          <p className="mt-0.5 text-[12px] text-[#9b978f]">{description}</p>
        )}
      </div>
      {action}
    </div>
    <div className="space-y-3">{children}</div>
  </section>
);

interface SettingRowProps {
  label: string;
  hint?: string;
  control: React.ReactNode;
}

export const SettingRow: React.FC<SettingRowProps> = ({ label, hint, control }) => (
  <div className="flex items-center justify-between gap-4 py-1">
    <div className="min-w-0">
      <div className="text-[13px] font-medium text-[#ede9e0]">{label}</div>
      {hint && <div className="text-[11.5px] text-[#8d8980] mt-0.5">{hint}</div>}
    </div>
    <div className="shrink-0">{control}</div>
  </div>
);

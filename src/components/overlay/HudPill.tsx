import React from "react";
import { cn } from "@/lib/utils";

interface HudPillProps {
  label?: string;
  horizontal: boolean;
  compact?: boolean;
  ultraCompact?: boolean;
  dark: boolean;
  pillOpacity: number;
  labelFontSize: number;
  highlight?: "none" | "amber" | "rose";
  onClick?: () => void;
  onMouseEnter?: () => void;
  onMouseLeave?: () => void;
  title?: string;
  children: React.ReactNode;
}

export const HudPill: React.FC<HudPillProps> = ({
  label,
  horizontal,
  compact = false,
  ultraCompact = false,
  dark,
  pillOpacity,
  labelFontSize,
  highlight = "none",
  onClick,
  onMouseEnter,
  onMouseLeave,
  title,
  children,
}) => {
  const baseBg = dark
    ? `rgba(0, 0, 0, ${pillOpacity.toFixed(2)})`
    : `rgba(12, 17, 29, ${(0.045 + pillOpacity * 0.055).toFixed(3)})`;

  const bg =
    highlight === "amber"
      ? dark
        ? "rgba(234, 179, 8, 0.18)"
        : "rgba(217, 119, 6, 0.14)"
      : highlight === "rose"
        ? dark
          ? "rgba(239, 68, 68, 0.18)"
          : "rgba(220, 38, 38, 0.13)"
        : baseBg;

  const effectiveLabelSize = ultraCompact
    ? Math.min(labelFontSize, 9.5)
    : compact
      ? Math.min(labelFontSize, 10)
      : labelFontSize;
  const labelWidth = horizontal ? undefined : Math.ceil(effectiveLabelSize * 3.1);
  const Tag = onClick ? "button" : "div";

  return (
    <Tag
      type={onClick ? "button" : undefined}
      onClick={onClick}
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
      title={title}
      className={cn(
        "flex items-center shrink-0 whitespace-nowrap select-none text-left border-0 outline-none",
        onClick && "cursor-pointer pressable",
        horizontal
          ? ultraCompact
            ? "rounded-full px-2 py-0.5 gap-1.5"
            : compact
              ? "rounded-full px-2.5 py-0.5 gap-2"
              : "rounded-full px-3 py-1 gap-2.5"
          : "rounded-[8px] px-3 py-1.5 gap-3 justify-between w-full",
      )}
      style={{
        backgroundColor: bg,
        minHeight: ultraCompact ? 22 : compact ? 24 : horizontal ? 28 : 32,
      }}
    >
      {label && (
        <span
          className="font-display font-medium uppercase tracking-[0.04em] shrink-0"
          style={{
            fontSize: effectiveLabelSize,
            width: labelWidth,
            color: dark ? "rgba(255, 255, 255, 0.62)" : "rgba(12, 17, 29, 0.56)",
          }}
        >
          {label}
        </span>
      )}
      <div className={cn("flex items-center shrink-0", ultraCompact ? "gap-1.5" : "gap-2")}>
        {children}
      </div>
    </Tag>
  );
};

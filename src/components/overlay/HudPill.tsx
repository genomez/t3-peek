import React from "react";
import { cn } from "@/lib/utils";

interface HudPillProps {
  label: string;
  horizontal: boolean;
  compact?: boolean;
  dark: boolean;
  pillOpacity: number;
  labelFontSize: number;
  highlight?: "none" | "amber" | "emerald" | "rose";
  onClick?: () => void;
  title?: string;
  children: React.ReactNode;
}

export const HudPill: React.FC<HudPillProps> = ({
  label,
  horizontal,
  compact = false,
  dark,
  pillOpacity,
  labelFontSize,
  highlight = "none",
  onClick,
  title,
  children,
}) => {
  const baseBg = dark
    ? `rgba(0, 0, 0, ${pillOpacity.toFixed(2)})`
    : `rgba(255, 255, 255, ${Math.min(0.92, pillOpacity + 0.14).toFixed(2)})`;

  const highlightBg =
    highlight === "amber"
      ? dark
        ? "rgba(245, 158, 11, 0.22)"
        : "rgba(245, 158, 11, 0.18)"
      : highlight === "rose"
        ? dark
          ? "rgba(244, 63, 94, 0.22)"
          : "rgba(244, 63, 94, 0.16)"
        : highlight === "emerald"
          ? dark
            ? "rgba(34, 197, 94, 0.16)"
            : "rgba(34, 197, 94, 0.14)"
          : baseBg;

  const highlightBorder =
    highlight === "amber"
      ? "rgba(245, 158, 11, 0.45)"
      : highlight === "rose"
        ? "rgba(244, 63, 94, 0.42)"
        : highlight === "emerald"
          ? "rgba(34, 197, 94, 0.32)"
          : dark
            ? "rgba(255, 255, 255, 0.05)"
            : "rgba(15, 23, 42, 0.06)";

  const effectiveLabelSize = compact ? Math.min(labelFontSize, 10) : labelFontSize;
  const labelWidth = horizontal ? undefined : Math.ceil(effectiveLabelSize * 3.1);

  const Tag = onClick ? "button" : "div";

  return (
    <Tag
      type={onClick ? "button" : undefined}
      onClick={onClick}
      title={title}
      className={cn(
        "flex items-center shrink-0 whitespace-nowrap select-none text-left",
        onClick && "cursor-pointer pressable",
        horizontal
          ? compact
            ? "rounded-full px-2.5 py-0.5 gap-2"
            : "rounded-full px-3 py-1 gap-2.5"
          : "rounded-[9px] px-3 py-1.5 gap-3 justify-between w-full",
      )}
      style={{
        backgroundColor: highlightBg,
        border: `1px solid ${highlightBorder}`,
        minHeight: compact ? 26 : horizontal ? 30 : 34,
      }}
    >
      <span
        className="font-display font-medium uppercase tracking-[0.06em] shrink-0"
        style={{
          fontSize: effectiveLabelSize,
          width: labelWidth,
          color: dark ? "rgba(255,255,255,0.62)" : "rgba(15,23,42,0.56)",
        }}
      >
        {label}
      </span>
      <div className="flex items-center gap-2 shrink-0">{children}</div>
    </Tag>
  );
};

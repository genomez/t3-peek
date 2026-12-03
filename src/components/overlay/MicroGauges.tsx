import React, { useId } from "react";

interface ProgressRingProps {
  ratio: number; // 0..1
  size?: number;
  strokeColor: string;
  trackColor: string;
}

export const ProgressRing: React.FC<ProgressRingProps> = ({
  ratio,
  size = 15,
  strokeColor,
  trackColor,
}) => {
  const clamped = Math.max(0, Math.min(1, ratio));
  const strokeWidth = Math.max(2, size * 0.14);
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - clamped);

  return (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${size} ${size}`}
      className="shrink-0 -rotate-90"
      aria-hidden="true"
    >
      <circle
        cx={size / 2}
        cy={size / 2}
        r={radius}
        fill="none"
        stroke={trackColor}
        strokeWidth={strokeWidth}
      />
      <circle
        cx={size / 2}
        cy={size / 2}
        r={radius}
        fill="none"
        stroke={strokeColor}
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeDasharray={circumference}
        strokeDashoffset={dashOffset}
      />
    </svg>
  );
};

interface ProgressBarProps {
  ratio: number; // 0..1
  width?: number;
  height?: number;
  fillColor: string;
  trackColor: string;
}

export const ProgressBar: React.FC<ProgressBarProps> = ({
  ratio,
  width = 24,
  height = 5,
  fillColor,
  trackColor,
}) => {
  const clamped = Math.max(0, Math.min(1, ratio));
  return (
    <div
      className="shrink-0 overflow-hidden rounded-full"
      style={{ width, height, backgroundColor: trackColor }}
      aria-hidden="true"
    >
      <div
        className="h-full rounded-full"
        style={{
          width: `${Math.round(clamped * 100)}%`,
          backgroundColor: fillColor,
        }}
      />
    </div>
  );
};

interface ActivitySparklineProps {
  series: number[];
  width?: number;
  height?: number;
  strokeColor: string;
  fillColor?: string;
}

/**
 * Cleanmeter-inspired faded-edge horizontal telemetry waveform.
 * Fades softly at both edges (0->18% and 82->100%) with sharp spike vertices
 * resting cleanly on a quiet baseline.
 */
export const ActivitySparkline: React.FC<ActivitySparklineProps> = ({
  series,
  width = 58,
  height = 14,
  strokeColor,
}) => {
  const gradId = useId();
  const values = series.length > 1 ? series : [0, 0, 0, 0, 0, 0];
  const peak = Math.max(4, ...values);
  const padTop = 1.5;
  const baseline = height - 1.5;
  const usableH = Math.max(3, baseline - padTop);
  const stepX = width / Math.max(1, values.length - 1);

  const points = values.map((val, idx) => {
    const x = idx * stepX;
    const y = baseline - (Math.max(0, val) / peak) * usableH;
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });

  const linePath = `M ${points.join(" L ")}`;

  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      className="shrink-0 overflow-visible"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="0%">
          <stop offset="0%" stopColor={strokeColor} stopOpacity="0" />
          <stop offset="18%" stopColor={strokeColor} stopOpacity="0.95" />
          <stop offset="82%" stopColor={strokeColor} stopOpacity="0.95" />
          <stop offset="100%" stopColor={strokeColor} stopOpacity="0" />
        </linearGradient>
      </defs>
      <path
        d={linePath}
        fill="none"
        stroke={`url(#${gradId})`}
        strokeWidth={1.35}
        strokeLinecap="round"
        strokeLinejoin="miter"
      />
    </svg>
  );
};

interface HearthEmblemProps {
  size?: number;
  status?: "working" | "attention" | "idle" | "offline";
}

export const HearthEmblem: React.FC<HearthEmblemProps> = ({
  size = 18,
  status = "working",
}) => {
  const coreColor =
    status === "attention"
      ? "#fbbf24"
      : status === "working"
        ? "#34d399"
        : status === "idle"
          ? "#f59e0b"
          : "#71717a";

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      className="shrink-0"
      aria-hidden="true"
    >
      <rect
        x="1.5"
        y="4.5"
        width="21"
        height="15"
        rx="7.5"
        fill="rgba(0,0,0,0.38)"
        stroke="rgba(255,248,238,0.18)"
        strokeWidth="1.2"
      />
      <circle cx="8" cy="12" r="4" fill={coreColor} fillOpacity="0.24" />
      <circle cx="8" cy="12" r="2.2" fill={coreColor} />
      <path
        d="M12.5 13.2 L14.2 13.2 L15.4 9.8 L17.1 14.3 L18.5 11.1 L19.6 12.6 L20.8 12.6"
        stroke={coreColor}
        strokeWidth="1.35"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
};

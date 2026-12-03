import React, { useId } from "react";

interface ProgressRingProps {
  ratio: number;
  size?: number;
  strokeColor: string;
  trackColor: string;
}

export const ProgressRing: React.FC<ProgressRingProps> = ({
  ratio,
  size = 14,
  strokeColor,
  trackColor,
}) => {
  const clamped = Math.max(0, Math.min(1, ratio));
  const strokeWidth = Math.max(1.8, size * 0.14);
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
  ratio: number;
  width?: number;
  height?: number;
  fillColor: string;
  trackColor: string;
}

export const ProgressBar: React.FC<ProgressBarProps> = ({
  ratio,
  width = 22,
  height = 4,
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
}

export const ActivitySparkline: React.FC<ActivitySparklineProps> = ({
  series,
  width = 52,
  height = 10,
  strokeColor,
}) => {
  const gradId = useId();
  const values = series.length > 1 ? series : [0, 0, 0, 0, 0, 0];
  const peak = Math.max(4, ...values);
  const padTop = 1;
  const baseline = height - 1;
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
          <stop offset="20%" stopColor={strokeColor} stopOpacity="0.92" />
          <stop offset="80%" stopColor={strokeColor} stopOpacity="0.92" />
          <stop offset="100%" stopColor={strokeColor} stopOpacity="0" />
        </linearGradient>
      </defs>
      <path
        d={linePath}
        fill="none"
        stroke={`url(#${gradId})`}
        strokeWidth={1.2}
        strokeLinecap="round"
        strokeLinejoin="miter"
      />
    </svg>
  );
};

interface HearthMarkProps {
  size?: number;
  dotColor?: string;
}

export const HearthMark: React.FC<HearthMarkProps> = ({
  size = 20,
  dotColor = "#22c55e",
}) => (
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
      y="5"
      width="21"
      height="14"
      rx="7"
      fill="#0b0b0d"
      stroke="rgba(255,255,255,0.16)"
      strokeWidth="1.25"
    />
    <circle cx="8" cy="12" r="2.2" fill={dotColor} />
    <path
      d="M12.2 13.2 L14 13.2 L15.2 9.6 L16.9 14.2 L18.3 11.2 L19.4 12.6 L20.6 12.6"
      stroke="#f4f4f5"
      strokeWidth="1.35"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

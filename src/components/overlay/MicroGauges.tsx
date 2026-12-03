import React from "react";

interface ProgressRingProps {
  ratio: number; // 0..1
  size?: number;
  strokeColor: string;
  trackColor: string;
}

export const ProgressRing: React.FC<ProgressRingProps> = ({
  ratio,
  size = 16,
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

interface ActivitySparklineProps {
  series: number[];
  width?: number;
  height?: number;
  strokeColor: string;
  fillColor: string;
}

export const ActivitySparkline: React.FC<ActivitySparklineProps> = ({
  series,
  width = 64,
  height = 18,
  strokeColor,
  fillColor,
}) => {
  const values = series.length > 1 ? series : [0, 0, 0, 0, 0];
  const peak = Math.max(4, ...values);
  const padY = 2;
  const usableH = Math.max(4, height - padY * 2);
  const stepX = width / Math.max(1, values.length - 1);

  const points = values.map((val, idx) => {
    const x = idx * stepX;
    const y = height - padY - (Math.max(0, val) / peak) * usableH;
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });

  const linePath = `M ${points.join(" L ")}`;
  const areaPath = `${linePath} L ${width.toFixed(1)},${height} L 0,${height} Z`;

  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      className="shrink-0 overflow-visible"
      aria-hidden="true"
    >
      <path d={areaPath} fill={fillColor} />
      <path
        d={linePath}
        fill="none"
        stroke={strokeColor}
        strokeWidth={1.5}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
};

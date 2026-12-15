import React, { useId } from "react";

interface ProgressRingProps {
  runningCount: number;
  waitingCount?: number;
  offline?: boolean;
  size?: number;
  runningColor: string;
  waitingColor?: string;
  trackColor: string;
}

export const ProgressRing: React.FC<ProgressRingProps> = ({
  runningCount,
  waitingCount = 0,
  offline = false,
  size = 14,
  runningColor,
  waitingColor = "#eab308",
  trackColor,
}) => {
  const strokeWidth = Math.max(1.9, size * 0.145);
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const run = offline ? 0 : Math.max(0, runningCount);
  const wait = offline ? 0 : Math.max(0, waitingCount);
  const total = run + wait;

  // Build meaningful arc segments: 1 segment per active thread (up to 6), or proportional split when >6
  const segments: { startFrac: number; lenFrac: number; color: string }[] = [];

  if (total === 1) {
    segments.push({
      startFrac: 0,
      lenFrac: 1,
      color: run > 0 ? runningColor : waitingColor,
    });
  } else if (total > 1 && total <= 6) {
    const gapFrac = Math.min(0.085, 0.24 / total);
    const slotFrac = 1 / total;
    const arcFrac = Math.max(0.04, slotFrac - gapFrac);
    for (let i = 0; i < total; i++) {
      segments.push({
        startFrac: i * slotFrac + gapFrac / 2,
        lenFrac: arcFrac,
        color: i < run ? runningColor : waitingColor,
      });
    }
  } else if (total > 6) {
    const runFrac = run / total;
    const waitFrac = wait / total;
    if (run > 0 && wait > 0) {
      const gapFrac = 0.05;
      segments.push({
        startFrac: gapFrac / 2,
        lenFrac: Math.max(0.06, runFrac - gapFrac),
        color: runningColor,
      });
      segments.push({
        startFrac: runFrac + gapFrac / 2,
        lenFrac: Math.max(0.06, waitFrac - gapFrac),
        color: waitingColor,
      });
    } else {
      segments.push({
        startFrac: 0,
        lenFrac: 1,
        color: run > 0 ? runningColor : waitingColor,
      });
    }
  }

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
      {segments.map((seg, idx) => {
        const dashLen = circumference * seg.lenFrac;
        const gapLen = Math.max(0, circumference - dashLen);
        const offset = -circumference * seg.startFrac;
        return (
          <circle
            key={idx}
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke={seg.color}
            strokeWidth={strokeWidth}
            strokeLinecap="round"
            strokeDasharray={`${dashLen.toFixed(2)} ${gapLen.toFixed(2)}`}
            strokeDashoffset={offset.toFixed(2)}
          />
        );
      })}
    </svg>
  );
};

interface ProgressBarProps {
  runningCount: number;
  waitingCount?: number;
  offline?: boolean;
  width?: number;
  height?: number;
  runningColor: string;
  waitingColor?: string;
  trackColor: string;
}

export const ProgressBar: React.FC<ProgressBarProps> = ({
  runningCount,
  waitingCount = 0,
  offline = false,
  width = 24,
  height = 4,
  runningColor,
  waitingColor = "#eab308",
  trackColor,
}) => {
  const run = offline ? 0 : Math.max(0, runningCount);
  const wait = offline ? 0 : Math.max(0, waitingCount);
  const total = run + wait;

  if (total === 0) {
    return (
      <div
        className="shrink-0 rounded-full"
        style={{ width, height, backgroundColor: trackColor }}
        aria-hidden="true"
      />
    );
  }

  if (total <= 6) {
    return (
      <div
        className="shrink-0 flex items-center"
        style={{ width, height, gap: 2 }}
        aria-hidden="true"
      >
        {Array.from({ length: total }, (_, idx) => (
          <span
            key={idx}
            className="h-full flex-1 rounded-full"
            style={{
              backgroundColor: idx < run ? runningColor : waitingColor,
            }}
          />
        ))}
      </div>
    );
  }

  const runPct = Math.round((run / total) * 100);
  const waitPct = 100 - runPct;
  return (
    <div
      className="shrink-0 flex overflow-hidden rounded-full"
      style={{ width, height, backgroundColor: trackColor, gap: wait > 0 && run > 0 ? 1 : 0 }}
      aria-hidden="true"
    >
      {run > 0 && (
        <div
          className="h-full rounded-full"
          style={{ width: `${runPct}%`, backgroundColor: runningColor }}
        />
      )}
      {wait > 0 && (
        <div
          className="h-full rounded-full"
          style={{ width: `${waitPct}%`, backgroundColor: waitingColor }}
        />
      )}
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
  const hasActivity = values.some((v) => v > 0);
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
  const midOpacity = hasActivity ? "0.92" : "0.28";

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
          <stop offset="20%" stopColor={strokeColor} stopOpacity={midOpacity} />
          <stop offset="80%" stopColor={strokeColor} stopOpacity={midOpacity} />
          <stop offset="100%" stopColor={strokeColor} stopOpacity="0" />
        </linearGradient>
      </defs>
      <path
        d={linePath}
        fill="none"
        stroke={`url(#${gradId})`}
        strokeWidth={1.25}
        strokeLinecap="round"
        strokeLinejoin="miter"
      />
    </svg>
  );
};

interface LimitRingProps {
  pace?: number;
  percent: number;
  exhausted?: boolean;
  size?: number;
  strokeColor: string;
  trackColor: string;
}

export const LimitRing: React.FC<LimitRingProps> = ({
  pace,
  percent,
  exhausted = false,
  size = 15,
  strokeColor,
  trackColor,
}) => {
  const pct = Math.max(0, Math.min(100, percent));
  const strokeWidth = Math.max(1.9, size * 0.145);
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;

  if (exhausted) {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 16 16"
        className="shrink-0"
        aria-hidden="true"
      >
        <circle
          cx="8"
          cy="8"
          r="6.75"
          fill="rgba(239, 68, 68, 0.16)"
          stroke="#ef4444"
          strokeWidth="1.45"
        />
        <path
          d="M9.1 3.9L5.4 8.5h2.5l-1 3.6 3.7-4.6H8.1l1-3.6z"
          fill="#ef4444"
          opacity="0.35"
        />
        <line
          x1="4.4"
          y1="4.4"
          x2="11.6"
          y2="11.6"
          stroke="#ef4444"
          strokeWidth="1.55"
          strokeLinecap="round"
        />
      </svg>
    );
  }

  // The ring SVG is rotated -90 degrees, so zero starts at twelve o'clock.
  const marker = pace == null ? null : (
    <g transform={`translate(${size / 2} ${size / 2}) rotate(${pace * 3.6})`} pointerEvents="none">
      <path d={`M${size / 2 - strokeWidth - 0.6} 0H${size / 2}`} stroke="#101014" strokeWidth={2.2} />
      <path d={`M${size / 2 - strokeWidth - 0.6} 0H${size / 2}`} stroke="white" strokeWidth={1.1} />
    </g>
  );

  // A dashed ring marks an empty gauge.
  if (pct <= 0) {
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
          strokeWidth={Math.max(1.5, strokeWidth * 0.85)}
          strokeDasharray="2.2 2.2"
          strokeLinecap="round"
        />
        {marker}
      </svg>
    );
  }

  const visualRatio = marker || pct === 100 ? pct / 100 : Math.max(0.08, Math.min(0.94, pct / 100));
  const dashOffset = circumference * (1 - visualRatio);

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
        strokeLinecap={marker ? "butt" : "round"}
        strokeDasharray={circumference}
        strokeDashoffset={dashOffset}
        style={{
          transition: "stroke-dashoffset 220ms var(--ease-out), stroke 180ms ease",
        }}
      />
      {marker}
    </svg>
  );
};

interface LimitBarProps {
  percent: number;
  exhausted?: boolean;
  width?: number;
  height?: number;
  fillColor: string;
  trackColor: string;
}

export const LimitBar: React.FC<LimitBarProps> = ({
  percent,
  exhausted = false,
  width = 22,
  height = 5,
  fillColor,
  trackColor,
}) => {
  const pct = Math.max(0, Math.min(100, percent));

  if (exhausted) {
    return (
      <span className="inline-flex items-center gap-1 shrink-0" aria-hidden="true">
        <svg width={13} height={13} viewBox="0 0 16 16" className="shrink-0">
          <circle
            cx="8"
            cy="8"
            r="6.75"
            fill="rgba(239, 68, 68, 0.16)"
            stroke="#ef4444"
            strokeWidth="1.45"
          />
          <line
            x1="4.4"
            y1="4.4"
            x2="11.6"
            y2="11.6"
            stroke="#ef4444"
            strokeWidth="1.55"
            strokeLinecap="round"
          />
        </svg>
      </span>
    );
  }

  if (pct <= 0) {
    return (
      <div
        className="shrink-0 rounded-full"
        style={{
          width,
          height,
          border: `1px dashed ${trackColor}`,
          backgroundColor: "transparent",
        }}
        aria-hidden="true"
      />
    );
  }

  const visualPct = pct === 100 ? 100 : Math.max(12, Math.min(96, Math.round(pct)));
  return (
    <div
      className="shrink-0 overflow-hidden rounded-full"
      style={{ width, height, backgroundColor: trackColor }}
      aria-hidden="true"
    >
      <div
        className="h-full rounded-full"
        style={{
          width: `${visualPct}%`,
          backgroundColor: fillColor,
          transition: "width 220ms var(--ease-out), background-color 180ms ease",
        }}
      />
    </div>
  );
};

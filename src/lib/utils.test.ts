import { describe, expect, it } from "vitest";
import {
  compactModelName,
  computeLimitsRevealLingerMs,
  dockQuotaLabel,
  quotaPace,
  formatQuotaWindow,
  formatElapsed,
  formatQuotaPercent,
  formatRelativeTime,
  formatResetCountdown,
  providerQuotaPercent,
  truncateLabel,
} from "./utils";

describe("dockQuotaLabel", () => {
  it("uses the same shorthand for weekly windows", () => {
    expect(dockQuotaLabel("Weekly")).toBe("7d");
    expect(dockQuotaLabel("7d")).toBe("7d");
  });

  it.each(["Weekly · Sonnet", "Gemini · Weekly", "5h", "Monthly"])(
    "preserves %s",
    (label) => expect(dockQuotaLabel(label)).toBe(label),
  );
});

describe("formatElapsed", () => {
  it("formats minutes and seconds with zero padding", () => {
    const now = Date.parse("2026-12-03T20:10:05.000Z");
    expect(formatElapsed("2026-12-03T20:06:00.000Z", now)).toBe("04:05");
  });

  it("formats hours and minutes for long-running runs", () => {
    const now = Date.parse("2026-12-03T22:15:00.000Z");
    expect(formatElapsed("2026-12-03T20:06:00.000Z", now)).toBe("2h 09m");
  });

  it("returns placeholder on invalid timestamp", () => {
    expect(formatElapsed(null)).toBe("--:--");
  });
});

describe("compactModelName", () => {
  it("strips vendor prefixes and trailing date tags", () => {
    expect(compactModelName("anthropic/claude-sonnet-4-20250514")).toBe("claude-sonnet-4");
    expect(compactModelName("gemini-4-neon")).toBe("gemini-4-neon");
  });
});

describe("truncateLabel", () => {
  it("normalizes whitespace and truncates cleanly", () => {
    expect(truncateLabel("Build   the   HUD   overlay", 14)).toBe("Build the HUD…");
  });
});

describe("formatRelativeTime", () => {
  it("returns crisp relative timestamps", () => {
    const now = Date.parse("2026-12-03T20:10:00.000Z");
    expect(formatRelativeTime("2026-12-03T20:09:55.000Z", now)).toBe("just now");
    expect(formatRelativeTime("2026-12-03T20:09:20.000Z", now)).toBe("40s ago");
    expect(formatRelativeTime("2026-12-03T19:55:00.000Z", now)).toBe("15m ago");
  });
});

describe("formatResetCountdown", () => {
  it("formats future durations and returns null for past or invalid dates", () => {
    const now = Date.parse("2026-12-06T09:10:00.000Z");
    expect(formatResetCountdown("2026-12-06T09:49:56.000Z", now)).toBe("39m");
    expect(formatResetCountdown("2026-12-06T12:51:22.000Z", now)).toBe("3h 41m");
    expect(formatResetCountdown("2026-12-11T06:26:20.000Z", now)).toBe("4d 21h");
    expect(formatResetCountdown("2026-12-06T09:00:00.000Z", now)).toBeNull();
    expect(formatResetCountdown(null, now)).toBeNull();
  });
});

describe("providerQuotaPercent", () => {
  it("shows complementary percentages for a reported quota window", () => {
    const window = { isExact: true, usedPercent: 37.5 };
    expect(providerQuotaPercent(window, "usage")).toBe(37.5);
    expect(providerQuotaPercent(window, "remaining")).toBe(62.5);
  });

  it("distinguishes an unused quota from an exhausted quota and missing data", () => {
    expect(providerQuotaPercent({ isExact: true, usedPercent: 0 }, "remaining")).toBe(100);
    expect(providerQuotaPercent({ isExact: true, usedPercent: 100 }, "remaining")).toBe(0);
    expect(providerQuotaPercent({ isExact: false, usedPercent: 0 }, "remaining")).toBeNull();
  });

  it("does not round a nearly exhausted allowance to an empty one", () => {
    const window = { isExact: true, usedPercent: 99.96 };
    expect(formatQuotaPercent(providerQuotaPercent(window, "usage"))).toBe(">99.9%");
    expect(formatQuotaPercent(providerQuotaPercent(window, "remaining"))).toBe("<0.1%");
    expect(formatQuotaPercent(null)).toBe("—");
  });
});

describe("computeLimitsRevealLingerMs", () => {
  it("gives a brief 1.0–1.2s linger on a quick brush or glance", () => {
    expect(computeLimitsRevealLingerMs(60, { directHover: false })).toBe(1000);
    expect(computeLimitsRevealLingerMs(60, { directHover: true })).toBe(1200);
  });

  it("scales smoothly up to 2.4s as dwell time increases or when clicked", () => {
    const mid = computeLimitsRevealLingerMs(425, { directHover: true });
    expect(mid).toBeGreaterThan(1500);
    expect(mid).toBeLessThan(2100);
    expect(computeLimitsRevealLingerMs(900, { directHover: true })).toBe(2400);
    expect(computeLimitsRevealLingerMs(20, { clicked: true })).toBe(2400);
  });
});

describe("quotaPace", () => {
  const now = Date.UTC(2026, 1, 1);
  const reset = (minutes: number) => new Date(now + minutes * 60000).toISOString();
  const week = { checkedAt: new Date(now).toISOString(), windowDurationMins: 10080, resetsAt: reset(7056), isExact: true, usedPercent: 40 };

  it("mirrors the tick but keeps the usage comparison in remaining mode", () => {
    expect(quotaPace(week, "usage", now)).toEqual({ marker: 30, fresh: true, hint: "30% elapsed · 40% used 🔴 Above pace" });
    expect(quotaPace(week, "remaining", now)).toEqual({ marker: 70, fresh: true, hint: "30% elapsed · 40% used 🔴 Above pace" });
  });

  it("follows each reset independently, including idle time and zero usage", () => {
    const session = { ...week, windowDurationMins: 300, resetsAt: reset(240), usedPercent: 0 };
    expect(quotaPace(session, "usage", now)?.marker).toBeCloseTo(20);
    expect(quotaPace({ ...session, checkedAt: reset(90) }, "usage", now + 90 * 60000)?.hint).toBe("50% elapsed · 0% used 🟢 Below pace");
    expect(quotaPace({ ...week, usedPercent: 30 }, "usage", now)?.hint).toContain("🟡 On pace");
  });

  it("shows usage once and preserves the remaining amount when requested", () => {
    const win = { ...week, id: "week", label: "7d", detail: "Weekly (7d)", usedPercent: 3, resetsAt: reset(8961) };
    const line = "11.1% elapsed · 3% used 🟢 Below pace";
    expect(formatQuotaWindow(win, "usage", now, quotaPace(win, "usage", now)))
      .toBe(["Weekly (7d)", "Resets in 6d 5h", line].join("\n"));
    expect(formatQuotaWindow(win, "remaining", now, quotaPace(win, "remaining", now)))
      .toContain("97% remaining\nResets in 6d 5h\n" + line);
    expect(formatQuotaWindow(win, "usage", now)).toBe("Weekly (7d)\n3% used\nResets in 6d 5h");
  });

  it("treats a difference of up to one displayed percentage point as on pace", () => {
    for (const usedPercent of [29, 31]) {
      expect(quotaPace({ ...week, usedPercent }, "usage", now)?.hint).toContain("🟡 On pace");
    }
    expect(quotaPace({ ...week, usedPercent: 28.9 }, "usage", now)?.hint).toContain("🟢 Below pace");
    expect(quotaPace({ ...week, usedPercent: 31.1 }, "usage", now)?.hint).toContain("🔴 Above pace");
  });

  it("keeps the clock but withholds comparisons without a recent reading", () => {
    for (const checkedAt of [undefined, "invalid", reset(-21), reset(1)]) {
      expect(quotaPace({ ...week, checkedAt }, "usage", now)).toEqual({
        marker: 30, fresh: false, hint: "30% elapsed · Waiting for a fresh usage reading",
      });
    }
  });

  it("omits expired, incomplete, impossible or exhausted windows", () => {
    for (const patch of [
      { resetsAt: null }, { resetsAt: "invalid" }, { resetsAt: reset(0) }, { resetsAt: reset(10081) },
      { windowDurationMins: undefined }, { windowDurationMins: 0 }, { isExact: false },
      { usedPercent: NaN }, { usedPercent: 100 },
    ]) expect(quotaPace({ ...week, ...patch }, "usage", now)).toBeNull();
  });
});

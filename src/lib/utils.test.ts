import { describe, expect, it } from "vitest";
import { compactModelName, formatElapsed, formatRelativeTime, truncateLabel } from "./utils";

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

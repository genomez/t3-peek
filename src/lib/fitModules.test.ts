import { describe, expect, it } from "vitest";
import { fitModules } from "./fitModules";

describe("dock module placement", () => {
  const keys = ["run", "wait", "now", "limits"];
  const widths = { run: 60, wait: 70, limits: 180 };
  it("prioritizes pending input and leaves space for More", () => {
    expect([...fitModules(keys, widths, 167, 3, true)]).toEqual(["wait"]);
  });
  it("keeps the amber RUN cue visible when WAIT is disabled", () => {
    const enabled = ["run", "now", "limits"];
    expect([...fitModules(enabled, widths, 180, 3, true)]).toEqual(["run"]);
    expect([...fitModules(enabled, widths, 180, 3, false)]).toEqual(["now"]);
  });
  it("uses the last slot when everything fits exactly", () => {
    expect(fitModules(keys, widths, 479, 3, false).size).toBe(4);
  });
  it("keeps the same controls across title lengths", () => {
    const fit = (now: number) => fitModules(keys, { ...widths, now }, 270, 3, false);
    expect(fit(80)).toEqual(fit(220));
    expect([...fit(220)]).toEqual(["now", "run"]);
  });
  it("keeps a title beside More in the smallest dock", () => {
    expect([...fitModules(keys, widths, 167, 3, false)]).toEqual(["now"]);
  });
  it("makes oversized modules reachable via More", () => {
    expect(fitModules(["limits"], widths, 167, 3, false).size).toBe(0);
  });
});

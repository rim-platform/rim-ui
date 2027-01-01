import { describe, expect, it } from "vitest";

import { formatRunningTime } from "./sessionText";

describe("formatRunningTime", () => {
  it.each([
    [-5_000, "0 s"],
    [0, "0 s"],
    [42_999, "42 s"],
    [60_000, "1 min 0 s"],
    [102_000, "1 min 42 s"],
    [599_000, "9 min 59 s"],
    [600_000, "10 min"],
    [3_599_000, "59 min"],
    [3_600_000, "1 h 0 min"],
    [3_900_000, "1 h 5 min"],
    [90_000_000, "25 h 0 min"],
  ])("writes %i ms as %s", (ms, text) => {
    expect(formatRunningTime(ms)).toBe(text);
  });
});

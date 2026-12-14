import { afterEach, describe, expect, it, vi } from "vitest";

import { formatShortTime } from "./formatShortTime";
import { forceEnUsTimes } from "../../../../test/forceEnUsTimes";

describe("formatShortTime", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("asks for the hour without a leading zero", () => {
    forceEnUsTimes();
    const spy = vi.spyOn(Date.prototype, "toLocaleTimeString");
    formatShortTime(new Date(2026, 3, 5, 9, 15).toISOString());
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy.mock.calls[0][1]).toMatchObject({ hour: "numeric", minute: "2-digit" });
  });

  it("wraps the time in brackets", () => {
    expect(formatShortTime(new Date(2026, 3, 5, 9, 15).toISOString())).toMatch(/^\[.+\]$/);
  });
});

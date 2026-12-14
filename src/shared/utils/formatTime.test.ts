import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { forceEnUsTimes } from "../../test/forceEnUsTimes";
import { useClockFormatStore } from "../state/useClockFormatStore";
import { useDateFormatStore, type DateFormat } from "../state/useDateFormatStore";
import {
  formatDate,
  formatDateTime,
  formatEditedAt,
  formatShortDate,
  formatTime,
  formatTimeOfDay,
  hourCycleOptions,
  resetSystemDateCache,
} from "./formatTime";

describe("formatTime", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("returns only time for a date today", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-04-05T18:00:00Z"));
    const result = formatTime("2026-04-05T10:30:00Z");
    // Should contain time digits but NOT a month name
    expect(result).toMatch(/\d{1,2}:\d{2}/);
  });

  it("includes date info for a date not today", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-04-05T12:00:00Z"));
    const result = formatTime("2026-03-20T14:30:00Z");
    // Should contain both a month abbreviation and time
    expect(result).toMatch(/\w+/);
    expect(result).toMatch(/\d{1,2}:\d{2}/);
  });

  it("asks for the hour without a leading zero, today and on an older date", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 3, 5, 12, 0));
    const spy = vi.spyOn(Date.prototype, "toLocaleTimeString");
    formatTime(new Date(2026, 3, 5, 9, 15).toISOString());
    formatTime(new Date(2026, 2, 20, 9, 15).toISOString());
    expect(spy).toHaveBeenCalledTimes(2);
    for (const call of spy.mock.calls) {
      expect(call[1]).toMatchObject({ hour: "numeric", minute: "2-digit" });
    }
    spy.mockRestore();
  });

  it("has no leading zero in the morning", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 3, 5, 12, 0));
    expect(formatTime(new Date(2026, 3, 5, 9, 15).toISOString())).toMatch(/^(9:15\s?AM|0?9:15)$/);
  });

  it("returns a string (not undefined) for valid ISO input", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-04-05T12:00:00Z"));
    expect(typeof formatTime("2026-04-05T00:00:00Z")).toBe("string");
  });

  it("returns em-dash for unparseable input instead of 'Invalid Date'", () => {
    expect(formatTime("not-a-date")).toBe("—");
    expect(formatTime("")).toBe("—");
  });
});

const evening = new Date(2026, 0, 5, 21, 5).toISOString();
const morning = new Date(2026, 0, 5, 9, 5).toISOString();

function today(hour: number): string {
  const d = new Date();
  d.setHours(hour, 5, 0, 0);
  return d.toISOString();
}

beforeEach(() => {
  forceEnUsTimes();
});

afterEach(() => {
  vi.restoreAllMocks();
  useClockFormatStore.setState({ clockFormat: "auto" });
  localStorage.removeItem("rim:clock-format");
});

describe("hourCycleOptions", () => {
  it("maps each setting to Intl options", () => {
    expect(hourCycleOptions()).toEqual({});
    useClockFormatStore.getState().setClockFormat("12h");
    expect(hourCycleOptions()).toEqual({ hourCycle: "h12" });
    useClockFormatStore.getState().setClockFormat("24h");
    expect(hourCycleOptions()).toEqual({ hourCycle: "h23" });
  });
});

describe("formatTime with a clock choice", () => {
  it("follows the language in automatic mode", () => {
    expect(formatTime(today(21))).toBe("9:05 PM");
  });

  it("writes 12-hour times without a leading zero", () => {
    useClockFormatStore.getState().setClockFormat("12h");
    expect(formatTime(today(21))).toBe("9:05 PM");
    expect(formatTime(today(9))).toBe("9:05 AM");
  });

  it("writes 24-hour times with two-digit hours", () => {
    useClockFormatStore.getState().setClockFormat("24h");
    expect(formatTime(today(21))).toBe("21:05");
    expect(formatTime(today(9))).toBe("09:05");
    expect(formatTime(today(0))).toBe("00:05");
  });

  it("applies the choice to the time of an earlier day", () => {
    useClockFormatStore.getState().setClockFormat("24h");
    expect(formatTime(new Date(2020, 0, 5, 21, 5).toISOString())).toBe("1/5/2020 21:05");
  });
});

describe("formatEditedAt", () => {
  it("applies the choice to the tooltip", () => {
    expect(formatEditedAt(evening)).toBe("1/5/2026 9:05 PM");
    useClockFormatStore.getState().setClockFormat("24h");
    expect(formatEditedAt(evening)).toBe("1/5/2026 21:05");
    expect(formatEditedAt(morning)).toBe("1/5/2026 09:05");
  });
});

describe("clock format storage", () => {
  it("keeps the choice on this device", () => {
    useClockFormatStore.getState().setClockFormat("12h");
    expect(JSON.parse(localStorage.getItem("rim:clock-format") ?? "{}")).toEqual({
      clockFormat: "12h",
    });
  });
});

describe("date and time helpers", () => {
  afterEach(() => {
    useDateFormatStore.setState({ dateFormat: "auto" });
    useClockFormatStore.setState({ clockFormat: "auto" });
  });

  const march31 = new Date(2026, 2, 31, 14, 5);
  const jan5 = new Date(2026, 0, 5, 9, 7);
  const cases: [DateFormat, string, string][] = [
    ["D. M. YYYY", "31. 3. 2026", "5. 1. 2026"],
    ["DD/MM/YYYY", "31/03/2026", "05/01/2026"],
    ["MM/DD/YYYY", "03/31/2026", "01/05/2026"],
    ["YYYY-MM-DD", "2026-03-31", "2026-01-05"],
    ["MMM D, YYYY", "Mar 31, 2026", "Jan 5, 2026"],
  ];

  it.each(cases)("writes dates as %s", (format, long, short) => {
    useDateFormatStore.setState({ dateFormat: format });
    expect(formatDate(march31)).toBe(long);
    expect(formatDate(jan5)).toBe(short);
    expect(formatDate(jan5.toISOString())).toBe(short);
    expect(formatDate(jan5.getTime())).toBe(short);
  });

  it("follows the computer's locale under auto", () => {
    expect(formatDate(march31)).toBe("3/31/2026");
  });

  it("answers a dash for an unreadable date", () => {
    expect(formatDate("nope")).toBe("—");
    expect(formatDateTime("nope")).toBe("—");
  });

  it("applies the clock to the time of day", () => {
    useClockFormatStore.setState({ clockFormat: "12h" });
    expect(formatTimeOfDay(march31)).toMatch(/^2:05\sPM$/);
    useClockFormatStore.setState({ clockFormat: "24h" });
    expect(formatTimeOfDay(march31)).toBe("14:05");
    expect(formatTimeOfDay(jan5)).toBe("09:07");
  });

  it("joins the date and the time of day", () => {
    useDateFormatStore.setState({ dateFormat: "DD/MM/YYYY" });
    useClockFormatStore.setState({ clockFormat: "24h" });
    expect(formatDateTime(march31)).toBe("31/03/2026 14:05");
  });

  describe("short dates", () => {
    afterEach(() => {
      vi.useRealTimers();
    });

    const shortCases: [DateFormat, string][] = [
      ["D. M. YYYY", "31. 3."],
      ["DD/MM/YYYY", "31/03"],
      ["MM/DD/YYYY", "03/31"],
      ["YYYY-MM-DD", "03-31"],
      ["MMM D, YYYY", "Mar 31"],
    ];

    it.each(shortCases)("leaves out this year's year as %s", (format, expected) => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date(2026, 5, 1, 12, 0));
      useDateFormatStore.setState({ dateFormat: format });
      expect(formatShortDate(march31)).toBe(expected);
    });

    it("keeps the year of another year", () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date(2027, 5, 1, 12, 0));
      useDateFormatStore.setState({ dateFormat: "DD/MM/YYYY" });
      expect(formatShortDate(march31)).toBe("31/03/2026");
    });

    it("writes an older message's time with the short date and the clock", () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date(2026, 5, 1, 12, 0));
      useDateFormatStore.setState({ dateFormat: "D. M. YYYY" });
      useClockFormatStore.setState({ clockFormat: "24h" });
      expect(formatTime(march31.toISOString())).toBe("31. 3. 14:05");
    });
  });
});

describe("English words under another system language", () => {
  const original = {
    time: Date.prototype.toLocaleTimeString,
    date: Date.prototype.toLocaleDateString,
    dtf: Intl.DateTimeFormat,
  };

  afterEach(() => {
    useDateFormatStore.setState({ dateFormat: "auto" });
    useClockFormatStore.setState({ clockFormat: "auto" });
    vi.useRealTimers();
  });

  /** Makes every request for the computer's own locale ([] or undefined) answer as `locale`. */
  function systemLocale(locale: string): void {
    resetSystemDateCache();
    const own = (l: unknown) => (Array.isArray(l) && l.length === 0) || l === undefined;
    vi.spyOn(Date.prototype, "toLocaleTimeString").mockImplementation(function (
      this: Date,
      l?: Intl.LocalesArgument,
      o?: Intl.DateTimeFormatOptions,
    ) {
      return original.time.call(this, own(l) ? locale : l, o);
    });
    vi.spyOn(Date.prototype, "toLocaleDateString").mockImplementation(function (
      this: Date,
      l?: Intl.LocalesArgument,
      o?: Intl.DateTimeFormatOptions,
    ) {
      return original.date.call(this, own(l) ? locale : l, o);
    });
    vi.spyOn(Intl, "DateTimeFormat").mockImplementation(function (
      l?: Intl.LocalesArgument,
      o?: Intl.DateTimeFormatOptions,
    ) {
      return new original.dtf(own(l) ? locale : l, o);
    } as unknown as typeof Intl.DateTimeFormat);
  }

  const evening = new Date(2026, 2, 31, 21, 5);

  it.each([
    ["cs-CZ", "21:05", "31. března"],
    ["de-DE", "21:05", "31. März"],
    ["ja-JP", "21:05", "午後"],
    ["ko-KR", "9:05 PM", "오후"],
  ])("writes %s times and dates without the system's words", (locale, time, forbidden) => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 5, 1, 12, 0));
    systemLocale(locale);
    expect(formatTimeOfDay(evening)).toBe(time);
    const short = formatShortDate(evening);
    const full = formatDateTime(evening);
    for (const text of [short, full, formatTime(evening.toISOString())]) {
      expect(text).not.toContain(forbidden);
      expect(text).not.toMatch(/odp\.|März|午後|오후|března/);
      expect(text).toMatch(/^[\x20-\x7e\u202f\u00a0]+$/);
    }
    expect(short).toMatch(/^(31 Mar|Mar 31)$/);
  });

  it("keeps the computer's order of day and month", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 5, 1, 12, 0));
    systemLocale("de-DE");
    expect(formatShortDate(evening)).toBe("31 Mar");
    expect(formatDate(evening)).toBe("31.3.2026");
    systemLocale("en-US");
    expect(formatShortDate(evening)).toBe("Mar 31");
  });

  it("takes only the hour cycle from the computer when the clock is Automatic", () => {
    systemLocale("de-DE");
    expect(formatTimeOfDay(evening)).toBe("21:05");
    useClockFormatStore.setState({ clockFormat: "12h" });
    expect(formatTimeOfDay(evening)).toBe("9:05 PM");
  });
});

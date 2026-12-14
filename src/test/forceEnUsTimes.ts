import { vi } from "vitest";

/** Makes Date's locale-sensitive formatters and the computer's own locale use en-US, so time assertions do not depend on the machine. */
export function forceEnUsTimes(): void {
  const DateTimeFormat = Intl.DateTimeFormat;
  vi.spyOn(Intl, "DateTimeFormat").mockImplementation(function (
    locales?: Intl.LocalesArgument,
    options?: Intl.DateTimeFormatOptions,
  ) {
    const own = locales === undefined || (Array.isArray(locales) && locales.length === 0);
    return new DateTimeFormat(own ? "en-US" : locales, options);
  } as unknown as typeof Intl.DateTimeFormat);
  for (const name of ["toLocaleTimeString", "toLocaleDateString", "toLocaleString"] as const) {
    const original = Date.prototype[name];
    vi.spyOn(Date.prototype, name).mockImplementation(function (
      this: Date,
      _locales?: Intl.LocalesArgument,
      options?: Intl.DateTimeFormatOptions,
    ) {
      return original.call(this, "en-US", options);
    });
  }
}

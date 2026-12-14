import { create } from "zustand";

/** How dates are written: the computer's region decides, or one fixed pattern. */
export type DateFormat =
  "auto" | "D. M. YYYY" | "DD/MM/YYYY" | "MM/DD/YYYY" | "YYYY-MM-DD" | "MMM D, YYYY";

/** Every date format, in the order Settings lists them. */
export const DATE_FORMATS: readonly DateFormat[] = [
  "auto",
  "D. M. YYYY",
  "DD/MM/YYYY",
  "MM/DD/YYYY",
  "YYYY-MM-DD",
  "MMM D, YYYY",
];

interface DateFormatState {
  dateFormat: DateFormat;
  setDateFormat: (value: DateFormat) => void;
}

const STORAGE_KEY = "rim:date-format";

function isDateFormat(value: unknown): value is DateFormat {
  return DATE_FORMATS.some((format) => format === value);
}

function loadDateFormat(): DateFormat {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed: unknown = JSON.parse(raw);
      if (parsed && typeof parsed === "object" && "dateFormat" in parsed) {
        if (isDateFormat(parsed.dateFormat)) return parsed.dateFormat;
      }
    }
  } catch {
    // Unreadable storage keeps the default.
  }
  return "auto";
}

/** The date format choice for this device, kept in local storage. */
export const useDateFormatStore = create<DateFormatState>((set) => ({
  dateFormat: loadDateFormat(),
  setDateFormat: (value) => {
    set({ dateFormat: value });
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ dateFormat: value }));
    } catch {
      // Storage full or unavailable: the choice holds for this session.
    }
  },
}));

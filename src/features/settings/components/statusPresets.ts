/** Ready-made statuses and expiry choices offered by the status menu. */

export interface StatusPreset {
  id: string;
  emoji: string;
  text: string;
  durationMinutes: number | null;
}

export const STATUS_PRESETS: StatusPreset[] = [
  { id: "lunch", emoji: "\u{1F355}", text: "Out for lunch", durationMinutes: 30 },
  { id: "dnd", emoji: "\u{1F507}", text: "Do not disturb", durationMinutes: 240 },
  { id: "meeting", emoji: "\u{1F4C5}", text: "In a meeting", durationMinutes: 60 },
  { id: "home", emoji: "\u{1F3E0}", text: "Working from home", durationMinutes: null },
];

export type DurationOption = { label: string; minutes: number | null };

export const DURATION_OPTIONS: DurationOption[] = [
  { label: "30 minutes", minutes: 30 },
  { label: "1 hour", minutes: 60 },
  { label: "4 hours", minutes: 240 },
  { label: "Today", minutes: -1 }, // special: until midnight
  { label: "Never", minutes: null },
];

/** Ready-made statuses and expiry choices offered by the status menu. */

/** The stable name of a ready-made status, independent of its wording. */
export type StatusPresetId = "lunch" | "dnd" | "meeting" | "home";

/** A ready-made status: its emoji, its words and how long it lasts by default. */
export interface StatusPreset {
  id: StatusPresetId;
  emoji: string;
  text: string;
  /** Minutes until it clears itself, or `null` for no end. */
  durationMinutes: number | null;
}

/** The ready-made statuses, in the order the menu shows them. */
export const STATUS_PRESETS: StatusPreset[] = [
  { id: "lunch", emoji: "\u{1F355}", text: "Out for lunch", durationMinutes: 30 },
  { id: "dnd", emoji: "\u{1F507}", text: "Do not disturb", durationMinutes: 240 },
  { id: "meeting", emoji: "\u{1F4C5}", text: "In a meeting", durationMinutes: 60 },
  { id: "home", emoji: "\u{1F3E0}", text: "Working from home", durationMinutes: null },
];

/** How long a status lasts: minutes, `-1` for until midnight, or `null` for no end. */
export type DurationOption = { label: string; minutes: number | null };

/** The choices for how long a status lasts, in the order the menu shows them. */
export const DURATION_OPTIONS: DurationOption[] = [
  { label: "30 minutes", minutes: 30 },
  { label: "1 hour", minutes: 60 },
  { label: "4 hours", minutes: 240 },
  { label: "Today", minutes: -1 },
  { label: "Never", minutes: null },
];

/** How long a ready-made status lasts, in the words of the custom duration choices. */
export function durationLabel(minutes: number | null): string {
  return DURATION_OPTIONS.find((o) => o.minutes === minutes)?.label ?? `${minutes} minutes`;
}

/** The availability the presence dot shows, in words. */
export function availabilityLabel(presence: string | undefined): string {
  return presence === "AWAY" ? "Away" : presence === "OFFLINE" ? "Offline" : "Online";
}

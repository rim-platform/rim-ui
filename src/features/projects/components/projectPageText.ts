/** What the project page says where sessions and the other agent parts are left out. */
export const AGENT_PARTS_DESKTOP_ONLY =
  "Sessions, notes, Brief me and Wrap up are in the desktop app.";

/** What the project page says of a project the home server refused to keep. */
export function notSyncedLine(message: string): string {
  return `Not synced to your other devices: ${message}`;
}

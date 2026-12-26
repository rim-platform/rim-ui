/** The localStorage key that says `accountId` is new on this device. */
function newHereKey(accountId: string): string {
  return `rim:new-here:${accountId}`;
}

/** Whether `accountId` was created on this device or linked to this desktop app. */
export function isNewHere(accountId: string | null | undefined): boolean {
  if (!accountId) return false;
  try {
    return localStorage.getItem(newHereKey(accountId)) !== null;
  } catch {
    return false;
  }
}

/** Notes that `accountId` is new on this device, which keeps Getting started on its Home. */
export function markNewHere(accountId: string): void {
  try {
    localStorage.setItem(newHereKey(accountId), "1");
  } catch {
    // Without the note the box leaves Home with its last step, which is harmless.
  }
}

/** Forgets the note, when the account is removed from this device. */
export function forgetNewHere(accountId: string): void {
  localStorage.removeItem(newHereKey(accountId));
}

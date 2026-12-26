/** The localStorage key that says `accountId` was created on this device. */
function newAccountKey(accountId: string): string {
  return `rim:created-here:${accountId}`;
}

/** Whether `accountId` was created on this device. */
export function wasCreatedHere(accountId: string | null | undefined): boolean {
  if (!accountId) return false;
  try {
    return localStorage.getItem(newAccountKey(accountId)) !== null;
  } catch {
    return false;
  }
}

/** Notes that `accountId` was created on this device, which keeps Getting started on its Home. */
export function markCreatedHere(accountId: string): void {
  try {
    localStorage.setItem(newAccountKey(accountId), "1");
  } catch {
    // Without the note the box leaves Home with its last step, which is harmless.
  }
}

/** Forgets the note, when the account is removed from this device. */
export function forgetCreatedHere(accountId: string): void {
  localStorage.removeItem(newAccountKey(accountId));
}

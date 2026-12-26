/** The localStorage key that says `accountId` has sent a message. */
function saidHelloKey(accountId: string): string {
  return `rim:said-hello:${accountId}`;
}

/** Whether `accountId` has sent a message from this device. */
export function hasSaidHello(accountId: string | null | undefined): boolean {
  if (!accountId) return false;
  try {
    return localStorage.getItem(saidHelloKey(accountId)) !== null;
  } catch {
    return false;
  }
}

/** Notes that `accountId` has sent a message, which ticks off Say hello in Getting started. */
export function markSaidHello(accountId: string | null | undefined): void {
  if (!accountId) return;
  try {
    localStorage.setItem(saidHelloKey(accountId), "1");
  } catch {
    // Storage that cannot be written leaves the step undone, which is harmless.
  }
}

/** Forgets that `accountId` has sent a message, when the account is removed from this device. */
export function forgetSaidHello(accountId: string): void {
  localStorage.removeItem(saidHelloKey(accountId));
}

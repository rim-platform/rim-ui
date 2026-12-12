const STATUS_EXPIRY_KEY = "rim_status_expires_at";

/** Remembers on this device when the status ends, or forgets it when `expiresAt` is null. */
export function saveStatusExpiry(expiresAt: string | null) {
  if (expiresAt) {
    localStorage.setItem(STATUS_EXPIRY_KEY, expiresAt);
  } else {
    localStorage.removeItem(STATUS_EXPIRY_KEY);
  }
}

/** When the status ends, as an ISO time, or null when it has no end on this device. */
export function getStatusExpiry(): string | null {
  return localStorage.getItem(STATUS_EXPIRY_KEY);
}

/** Forgets when the status ends. */
export function clearStatusExpiry() {
  localStorage.removeItem(STATUS_EXPIRY_KEY);
}

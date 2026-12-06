import type { SessionCost } from "../../acp/acpClient";

/** @returns The share of the window in use from 0 to 1, or `null` when the window has no size. */
export function contextShare(used: number, size: number): number | null {
  if (size <= 0) return null;
  return Math.min(1, Math.max(0, used / size));
}

/** @returns `share` as a whole percent, `<1%` when it is above 0 but under a percent. */
export function formatShare(share: number): string {
  if (share > 0 && share < 0.01) return "<1%";
  return `${Math.round(share * 100)}%`;
}

const COMPACT = new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 });

/** @returns A token count in compact form, such as `53K`. */
export function formatTokens(tokens: number): string {
  return COMPACT.format(tokens);
}

/** @returns A cost as money for an ISO 4217 code, else as `12.3 credits`. */
export function formatCost(cost: SessionCost): string {
  if (/^[A-Z]{3}$/.test(cost.currency)) {
    try {
      return new Intl.NumberFormat("en", {
        style: "currency",
        currency: cost.currency,
        maximumFractionDigits: 2,
      }).format(cost.amount);
    } catch {
      // Not a currency code Intl knows: fall through to the plain form.
    }
  }
  return `${Math.round(cost.amount * 100) / 100} ${cost.currency}`;
}

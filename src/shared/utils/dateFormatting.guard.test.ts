/**
 * Every date and time the app shows goes through the helpers in `formatTime.ts`, so the device's
 * date format and clock apply everywhere. This test fails when another source file formats a date
 * with the locale methods or `Intl.DateTimeFormat` directly.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

const HELPERS = "src/shared/utils/formatTime.ts";

/** Files that may call the locale formatters, each with the reason it cannot use a helper. */
const ALLOWED: Record<string, string> = {
  "src/features/agents/cloud/SendToCloudDialog.tsx": "formats a number with thousands separators",
  "src/features/agents/cloud/cloudErrors.ts": "formats a number with thousands separators",
  "src/features/bots/components/ChannelsCutNotice.tsx":
    "formats a number with thousands separators",
  "src/features/agents/runtime/agentSessionNotifications.ts":
    "reads the parts of a date in a fixed locale to parse it",
  "src/features/notifications/rules.ts": "checks that a time zone name is valid",
};

const FORBIDDEN = [
  /\.toLocaleDateString\(/,
  /\.toLocaleTimeString\(/,
  /\.toLocaleString\(/,
  /Intl\.DateTimeFormat\(/,
];

function sources(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) sources(path, out);
    else if (/\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name)) out.push(path);
  }
  return out;
}

describe("date formatting", () => {
  it("goes through the helpers in formatTime.ts", () => {
    const offenders: string[] = [];
    for (const file of sources(join(process.cwd(), "src"))) {
      const shown = file
        .slice(process.cwd().length + 1)
        .split("\\")
        .join("/");
      if (shown === HELPERS || shown in ALLOWED) continue;
      const text = readFileSync(file, "utf8");
      if (FORBIDDEN.some((pattern) => pattern.test(text))) offenders.push(shown);
    }
    expect(offenders).toEqual([]);
  });

  it("keeps only files that still need an exception", () => {
    for (const file of Object.keys(ALLOWED)) {
      const text = readFileSync(join(process.cwd(), file), "utf8");
      expect(
        FORBIDDEN.some((pattern) => pattern.test(text)),
        file,
      ).toBe(true);
    }
  });
});

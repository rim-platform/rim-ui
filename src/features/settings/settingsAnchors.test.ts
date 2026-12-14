import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { SETTINGS_ANCHORS } from "./settingsAnchors";
import { SETTINGS_TABS, listedSettingsTab } from "./settingsTabs";

/** The text of every non-test source file under `dir`. */
function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sources(path);
    return /\.tsx$/.test(name) && !/\.test\.tsx$/.test(name) ? [readFileSync(path, "utf8")] : [];
  });
}

describe("settings anchors", () => {
  const texts = sources(join(__dirname, ".."));

  it("have unique ids that start with their tab", () => {
    const ids = SETTINGS_ANCHORS.map((anchor) => anchor.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const anchor of SETTINGS_ANCHORS) {
      expect(anchor.id.startsWith(`${anchor.tab}.`), anchor.id).toBe(true);
    }
  });

  it("belong to a listed tab", () => {
    const listed = new Set(SETTINGS_TABS.map((tab) => tab.key));
    for (const anchor of SETTINGS_ANCHORS) {
      expect(listed.has(listedSettingsTab(anchor.tab)), anchor.id).toBe(true);
    }
  });

  it("each mark a heading in a tab's source", () => {
    for (const anchor of SETTINGS_ANCHORS) {
      const marked = texts.filter((text) => text.includes(`data-settings-anchor="${anchor.id}"`));
      expect(marked, anchor.id).toHaveLength(1);
    }
  });

  it("are every mark the tabs carry", () => {
    const ids = new Set(SETTINGS_ANCHORS.map((anchor) => anchor.id));
    for (const text of texts) {
      for (const match of text.matchAll(/data-settings-anchor="([^"]+)"/g)) {
        expect(ids.has(match[1]!), match[1]).toBe(true);
      }
    }
  });
});

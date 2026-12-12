import { describe, expect, it } from "vitest";
import { SETTINGS_ANCHORS } from "./settingsAnchors";
import { SETTINGS_SEARCH_LIMIT, searchSettings } from "./settingsSearch";
import { SETTINGS_TABS } from "./settingsTabs";

const ALL = SETTINGS_TABS;

describe("searchSettings", () => {
  it("finds a tab by its label", () => {
    const results = searchSettings("notif", ALL);
    expect(results[0]).toMatchObject({
      kind: "tab",
      tab: "notifications",
      label: "Notifications",
      context: "Messaging",
    });
  });

  it("finds a section by its label and names its tab", () => {
    expect(searchSettings("transfer", ALL)).toEqual([
      expect.objectContaining({
        kind: "section",
        anchorId: "workspace.transfer-ownership",
        tab: "workspace",
        context: "Workspace",
      }),
    ]);
  });

  it("finds a tab and a section by a keyword", () => {
    const results = searchSettings("hotkey", ALL);
    expect(results.map((r) => r.id)).toContain("keyboard");
    expect(results.map((r) => r.id)).toContain("keyboard.profile");
  });

  it("finds the sections of a tab by the tab's label", () => {
    const ids = searchSettings("direct messages", ALL).map((r) => r.id);
    expect(ids).toContain("direct-messages.outside");
  });

  it("ignores case and accents", () => {
    expect(searchSettings("NOTÍFICATIONS", ALL)[0]?.tab).toBe("notifications");
    expect(searchSettings("  sign OUT ", ALL).map((r) => r.id)).toContain("account.sign-out");
  });

  it("lists tabs before sections", () => {
    const kinds = searchSettings("workspace", ALL).map((r) => r.kind);
    const firstSection = kinds.indexOf("section");
    expect(firstSection).toBeGreaterThan(0);
    expect(kinds.slice(firstSection)).not.toContain("tab");
  });

  it("leaves out the tabs a person is not offered", () => {
    const withoutWorkspace = ALL.filter((tab) => tab.key !== "workspace");
    const ids = searchSettings("transfer", withoutWorkspace).map((r) => r.id);
    expect(ids).toEqual([]);
    expect(searchSettings("ownership", withoutWorkspace)).toEqual([]);
  });

  it("finds nothing for an empty or blank query", () => {
    expect(searchSettings("", ALL)).toEqual([]);
    expect(searchSettings("   ", ALL)).toEqual([]);
  });

  it("lists at most twelve results", () => {
    expect(SETTINGS_ANCHORS.length + ALL.length).toBeGreaterThan(SETTINGS_SEARCH_LIMIT);
    expect(searchSettings("e", ALL)).toHaveLength(SETTINGS_SEARCH_LIMIT);
  });
});

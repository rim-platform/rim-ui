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
    expect(searchSettings("s", ALL)).toHaveLength(SETTINGS_SEARCH_LIMIT);
  });

  describe("matching words", () => {
    const ids = (query: string) => searchSettings(query, ALL).map((r) => r.id);

    it("matches the words of a query in any order", () => {
      expect(ids("rules workspace")).toContain("notifications.workspace-rules");
      expect(ids("workspace rules")).toContain("notifications.workspace-rules");
      expect(ids("rules for this workspace")).toContain("notifications.workspace-rules");
    });

    it("needs every word to match", () => {
      expect(ids("password zebra")).toEqual([]);
      expect(ids("rules zebra")).toEqual([]);
    });

    it("matches the start of a word", () => {
      expect(ids("noti")).toContain("notifications");
    });

    it("matches inside a word only from four characters", () => {
      expect(ids("ownersh")).toContain("workspace.transfer-ownership");
      expect(ids("ship")).toContain("workspace.transfer-ownership");
      expect(ids("hip")).not.toContain("workspace.transfer-ownership");
    });

    it("forgives one typo only from five characters", () => {
      expect(ids("notifcations")).toContain("notifications");
      expect(ids("transfre")).toContain("workspace.transfer-ownership");
      expect(ids("tarnsfer")).toContain("workspace.transfer-ownership");
      expect(ids("clok")).not.toContain("language.clock");
      expect(ids("sond")).toEqual([]);
    });

    it("drops stop words unless the query is only stop words", () => {
      expect(ids("the clock")).toContain("language.clock");
      expect(ids("the").length).toBeGreaterThan(0);
    });

    it("puts a label that starts with the word before a keyword match", () => {
      const result = ids("clock");
      expect(result[0]).toBe("language.clock");
      const keyword = ids("time");
      expect(keyword).toContain("language.clock");
    });

    it("puts an exact label first", () => {
      expect(ids("clock")[0]).toBe("language.clock");
      expect(ids("sign out")[0]).toBe("account.sign-out");
    });

    it("keeps accent folding with several words", () => {
      expect(ids("RULES for THÍS workspace")).toContain("notifications.workspace-rules");
    });

    it("reports the label ranges that matched", () => {
      const result = searchSettings("rules workspace", ALL).find(
        (r) => r.id === "notifications.workspace-rules",
      );
      expect(result?.labelMatches).toEqual([
        [0, 5],
        [15, 24],
      ]);
    });

    it("reports a keyword when only a keyword matched", () => {
      const result = searchSettings("mute", ALL).find(
        (r) => r.id === "notifications.workspace-rules",
      );
      expect(result?.labelMatches).toEqual([]);
      expect(result?.matchedKeyword).toBe("mute");
    });
  });
  it("puts a typo in a section's own label before a typo in a tab's keywords", () => {
    const results = searchSettings("keybindz", SETTINGS_TABS);
    expect(results.map((r) => r.label).slice(0, 2)).toEqual(["Keybinds", "Keyboard & shortcuts"]);
  });
  it("finds Status, 24h and the keyboard status bar", () => {
    expect(searchSettings("status", ALL).map((r) => r.id)).toContain("profile.status");
    expect(searchSettings("away", ALL).map((r) => r.id)).toContain("profile");
    expect(searchSettings("24h", ALL).map((r) => r.id)).toContain("language.clock");
    expect(searchSettings("status bar", ALL).map((r) => r.id)).toContain("keyboard");
  });

  it("forgives a typo inside a partly typed word", () => {
    expect(searchSettings("notifcat", ALL)[0]?.tab).toBe("notifications");
  });

  it("names a keyword only when it matched at the start of a word", () => {
    const dateResults = searchSettings("date", ALL);
    expect(dateResults.find((r) => r.id === "about")?.matchedKeyword).toBeUndefined();
    expect(searchSettings("hotkey", ALL).find((r) => r.id === "keyboard")?.matchedKeyword).toBe(
      "hotkeys",
    );
  });

  it("promises no theme setting", () => {
    expect(searchSettings("theme", ALL)).toEqual([]);
  });

  it("leaves out sections only the desktop app has when it is not the desktop", () => {
    expect(searchSettings("link device", ALL, true).map((r) => r.id)).toContain(
      "account.link-device",
    );
    expect(searchSettings("link device", ALL, false).map((r) => r.id)).not.toContain(
      "account.link-device",
    );
  });
});

import { describe, expect, it } from "vitest";

import { createPaletteSearch, fuzzySearchFactory, normalizeRanges } from "./paletteSearch";

interface Item {
  title: string;
  description: string;
  category: string;
}

function item(title: string, description: string, category: string): Item {
  return { title, description, category };
}

function titles(results: { item: Item }[]): string[] {
  return results.map((result) => result.item.title);
}

function categories(results: { item: Item }[]): string[] {
  return [...new Set(results.map((result) => result.item.category))];
}

describe("createPaletteSearch", () => {
  it("ranks a title prefix above scattered matches in another category", () => {
    const search = createPaletteSearch([
      item("Invite member", "Send an invitation to a new member", "Admin"),
      item("Reset Password", "Set a new password for a member", "Admin"),
      item("Search messages", "Search workspace messages by text content.", "Chat"),
    ]);

    const results = search("sea");

    expect(titles(results)[0]).toBe("Search messages");
    expect(results[0].titleRanges).toEqual([[0, 2]]);
    expect(categories(results)).toEqual(["Chat", "Admin"]);
  });

  it("orders groups by their best match and items within a group by match quality", () => {
    const search = createPaletteSearch([
      item("Invite member", "Invite someone to the workspace", "Admin"),
      item("Archive Member", "Move a member to the archive", "Chat"),
      item("Member List", "Show who is in the conversation", "Chat"),
    ]);

    expect(titles(search("mem"))).toEqual(["Member List", "Archive Member", "Invite member"]);
  });

  it("drops letters scattered through a description", () => {
    const search = createPaletteSearch([
      item("Invite member", "Send an invitation to a new member", "Admin"),
      item("Export Data", "For researchers and auditors", "Admin"),
    ]);

    expect(search("sea")).toEqual([]);
  });

  it("keeps a description word-start match below every title match", () => {
    const search = createPaletteSearch([
      item("Show Saved", "List the pinned messages", "Chat"),
      item("Purge Inbox", "Empty the inbox", "Admin"),
      item("Pin message", "Pin the selected message", "Pins"),
    ]);

    const results = search("pin");

    expect(titles(results)).toEqual(["Pin message", "Purge Inbox", "Show Saved"]);
    expect(results.map((result) => result.tier)).toEqual([0, 0, 1]);
    expect(results[2].titleRanges).toBeNull();
    expect(results[2].descriptionRanges).toEqual([[9, 11]]);
  });

  it("orders titles alphabetically inside a category for an empty query", () => {
    const search = createPaletteSearch([
      item("Create channel", "Create a channel", "Messages"),
      item("Toggle zen mode", "Hide everything but the timeline", "View"),
      item("New message", "Start a conversation", "Messages"),
      item("Cycle layout preset", "Switch to the next saved layout", "View"),
      item("Get recent messages", "Read the latest messages", "Messages"),
    ]);

    expect(titles(search(""))).toEqual([
      "Create channel",
      "Get recent messages",
      "New message",
      "Cycle layout preset",
      "Toggle zen mode",
    ]);
  });

  it("ranks focus plumbing last within Navigation for an empty query", () => {
    const search = createPaletteSearch([
      item("Cycle recent activity", "Step through recent activity", "Navigation"),
      item("Focus composer", "Move focus to the composer", "Navigation"),
      item("Next Channel", "Go to the next channel", "Navigation"),
      item("Focus the pane to the left", "Move focus left", "Navigation"),
      item("Go back", "Open the place you were before", "Navigation"),
      item("Focus Notes", "Not navigation", "Messages"),
    ]);

    expect(titles(search(""))).toEqual([
      "Go back",
      "Next Channel",
      "Cycle recent activity",
      "Focus composer",
      "Focus the pane to the left",
      "Focus Notes",
    ]);
  });

  it("groups by the built-in category order, then other categories alphabetically, for an empty query", () => {
    const search = createPaletteSearch([
      item("Search messages", "Search workspace messages", "Chat"),
      item("Invite member", "Invite someone", "Admin"),
      item("Toggle Zen mode", "Hide everything but the timeline", "View"),
      item("Refresh Pods", "Read the pods again", "Kubernetes Pods"),
      item("Rename workspace…", "Give the open workspace a new name", "Workspace"),
      item("Go back", "Open the place you were before this one", "Navigation"),
      item("Member List", "Show who is here", "Admin"),
    ]);

    for (const query of ["", "  "]) {
      const results = search(query);
      expect(titles(results)).toEqual([
        "Go back",
        "Rename workspace…",
        "Toggle Zen mode",
        "Invite member",
        "Member List",
        "Search messages",
        "Refresh Pods",
      ]);
      expect(
        results.every((result) => result.titleRanges === null && result.descriptionRanges === null),
      ).toBe(true);
    }
  });
});

describe("fuzzySearchFactory", () => {
  const createFuzzySearch = () => () => [];

  it("takes the function when the default export is the function", () => {
    expect(fuzzySearchFactory({ default: createFuzzySearch })).toBe(createFuzzySearch);
  });

  it("takes the function from the module object a production bundle gives as the default", () => {
    const moduleObject = { __esModule: true, default: createFuzzySearch };
    expect(fuzzySearchFactory({ default: moduleObject })).toBe(createFuzzySearch);
  });

  it("refuses a module without the function", () => {
    expect(() => fuzzySearchFactory({ default: {} })).toThrow(/createFuzzySearch/);
  });
});

describe("highlight ranges", () => {
  it("are sorted and free of overlaps for Focus the pane to the left", () => {
    const search = createPaletteSearch([
      item(
        "Focus the pane to the left",
        "Move keyboard focus to the pane on the left",
        "Workspace",
      ),
    ]);
    const [match] = search("Focus the pane to the left");
    for (const ranges of [match.titleRanges, match.descriptionRanges]) {
      let last = -1;
      for (const [start, end] of ranges ?? []) {
        expect(start).toBeGreaterThan(last);
        expect(end).toBeGreaterThanOrEqual(start);
        last = end;
      }
    }
  });

  it("merge duplicate and overlapping spans", () => {
    expect(
      normalizeRanges([
        [14, 16],
        [5, 9],
        [14, 16],
        [15, 20],
        [21, 22],
      ]),
    ).toEqual([
      [5, 9],
      [14, 22],
    ]);
    expect(normalizeRanges(null)).toBeNull();
  });
});

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  buildCloudPrompt,
  firstLine,
  isTriggerUrl,
  localStamp,
  parseRepository,
  providerName,
  type QuotedMessage,
} from "./cloudPrompt";

const zone = process.env.TZ;

beforeEach(() => {
  process.env.TZ = "Europe/Prague";
});

afterEach(() => {
  if (zone === undefined) delete process.env.TZ;
  else process.env.TZ = zone;
});

const MESSAGES: QuotedMessage[] = [
  {
    id: "m1",
    author: "Anna",
    sentAt: "2026-12-09T09:02:00Z",
    text: "Login on Safari loops back.\nStarted after Tuesday.",
  },
  { id: "m2", author: "Petr", sentAt: "2026-12-09T09:05:00Z", text: "session.ts​: the cookie" },
];

describe("buildCloudPrompt", () => {
  it("is the instruction alone, trimmed, without messages", () => {
    expect(
      buildCloudPrompt({
        instruction: "  Fix it\n",
        workspaceName: "Acme",
        channelName: "backend",
        messages: [],
      }),
    ).toBe("Fix it");
  });

  it("quotes each message after where they come from, oldest first, text unchanged", () => {
    expect(
      buildCloudPrompt({
        instruction: "Fix it",
        workspaceName: "Acme",
        channelName: "backend",
        messages: MESSAGES,
      }),
    ).toBe(
      "Fix it\n\nFrom #backend in Acme:\n\nAnna, 2026-12-09 10:02:\nLogin on Safari loops back.\nStarted after Tuesday.\n\nPetr, 2026-12-09 10:05:\nsession.ts​: the cookie",
    );
  });

  it("names only the channel without a workspace", () => {
    expect(
      buildCloudPrompt({
        instruction: "Fix it",
        workspaceName: null,
        channelName: "backend",
        messages: MESSAGES.slice(0, 1),
      }),
    ).toBe(
      "Fix it\n\nFrom #backend:\n\nAnna, 2026-12-09 10:02:\nLogin on Safari loops back.\nStarted after Tuesday.",
    );
  });
});

describe("localStamp", () => {
  it("writes the computer's local time", () => {
    expect(localStamp("2026-07-01T22:30:00Z")).toBe("2026-07-02 00:30");
    process.env.TZ = "America/New_York";
    expect(localStamp("2026-07-01T22:30:00Z")).toBe("2026-07-01 18:30");
  });
});

describe("firstLine", () => {
  it("is the first line with words, trimmed", () => {
    expect(firstLine("\n  \n  Fix the login  \nmore")).toBe("Fix the login");
    expect(firstLine("   ")).toBe("");
  });

  it("is cut to 120 characters with an ellipsis", () => {
    const line = firstLine("x".repeat(200));
    expect(line).toHaveLength(120);
    expect(line.endsWith("…")).toBe(true);
    expect(firstLine("y".repeat(120))).toBe("y".repeat(120));
  });
});

describe("parseRepository", () => {
  it.each([
    ["a/b", { owner: "a", repo: "b" }],
    [" a/b ", { owner: "a", repo: "b" }],
    ["https://github.com/a/b.git", { owner: "a", repo: "b" }],
    ["https://github.com/rim-platform/rim-ui", { owner: "rim-platform", repo: "rim-ui" }],
    ["a/b.c_d-e", { owner: "a", repo: "b.c_d-e" }],
  ])("accepts %j", (value, parsed) => {
    expect(parseRepository(value)).toEqual(parsed);
  });

  it.each(["a", "a/b/c", "-a/b", "a/..", "a/.", "", "a b/c", "https://gitlab.com/a/b"])(
    "refuses %j",
    (value) => {
      expect(parseRepository(value)).toBeNull();
    },
  );
});

describe("providerName", () => {
  it("names the company that receives the text", () => {
    expect(providerName("github")).toBe("GitHub");
    expect(providerName("claude")).toBe("Anthropic");
  });
});

describe("isTriggerUrl", () => {
  it("accepts only a routine's fire URL", () => {
    expect(isTriggerUrl("https://api.anthropic.com/v1/claude_code/routines/trig_abc123/fire")).toBe(
      true,
    );
    expect(isTriggerUrl("https://api.anthropic.com/v1/claude_code/routines/abc/fire")).toBe(false);
    expect(isTriggerUrl("http://api.anthropic.com/v1/claude_code/routines/trig_a/fire")).toBe(
      false,
    );
    expect(isTriggerUrl("https://evil.example/v1/claude_code/routines/trig_a/fire")).toBe(false);
  });
});

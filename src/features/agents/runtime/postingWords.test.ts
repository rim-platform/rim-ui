import { describe, expect, it } from "vitest";

import { askAgainInWords, channelsInWords, postingInWords } from "./postingWords";

describe("where an agent posts, in words", () => {
  it("names up to three channels and counts the rest", () => {
    expect(channelsInWords(["dev"])).toBe("#dev");
    expect(channelsInWords(["dev", "ops"])).toBe("#dev and #ops");
    expect(channelsInWords(["a", "b", "c"])).toBe("#a, #b and #c");
    expect(channelsInWords(["a", "b", "c", "d", "e"])).toBe("#a, #b, #c and 2 more");
    expect(channelsInWords(["a", "b", "c", "d"], 4)).toBe("#a, #b, #c and #d");
  });

  it("counts channels whose names aren't known", () => {
    expect(channelsInWords([null])).toBe("1 channel");
    expect(channelsInWords([null, null])).toBe("2 channels");
    expect(channelsInWords([null, "dev"])).toBe("#dev and 1 more");
  });

  it("shows invisible characters by name", () => {
    expect(channelsInWords(["d\u200bev"])).not.toContain("\u200b");
  });

  it("says the setting", () => {
    expect(postingInWords({ kind: "ask" }, [])).toBeNull();
    expect(postingInWords({ kind: "all" }, [])).toBe(
      "Posts without asking in every channel it can read",
    );
    expect(postingInWords({ kind: "chosen", channels: { w1: ["c1"] } }, ["dev"])).toBe(
      "Posts without asking in #dev",
    );
  });

  it("names the channel to ask again in, unless it is every one", () => {
    const chosen = { kind: "chosen" as const, channels: { w1: ["c1"] } };
    expect(askAgainInWords(chosen, "dev")).toBe("Ask me again in #dev");
    expect(askAgainInWords(chosen, null)).toBe("Ask me again in this channel");
    expect(askAgainInWords({ kind: "all" }, "dev")).toBe("Ask me again");
  });
});

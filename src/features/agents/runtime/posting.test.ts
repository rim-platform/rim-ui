import { describe, expect, it } from "vitest";

import {
  ASK,
  chosenChannels,
  createPostLimit,
  notifiesEveryone,
  postingAllowsMore,
  postingCovers,
  postingWithin,
  readPosting,
  samePosting,
  withoutChannel,
  type AgentPosting,
} from "./posting";

const ALL: AgentPosting = { kind: "all" };
const chosen = (channels: Record<string, string[]>): AgentPosting => ({ kind: "chosen", channels });
const some = (...channelIds: string[]) => ({ all: false, channelIds });

describe("readPosting", () => {
  it("reads what was kept, without repeats and empty workspaces", () => {
    expect(readPosting({ kind: "all", channels: 3 })).toEqual(ALL);
    expect(readPosting({ kind: "ask" })).toEqual(ASK);
    expect(readPosting({ kind: "chosen", channels: { w1: ["c1", "c1", "c2"], w2: [] } })).toEqual(
      chosen({ w1: ["c1", "c2"] }),
    );
  });

  it.each([
    undefined,
    null,
    true,
    "all",
    [],
    ["all"],
    {},
    { kind: "ALL" },
    { kind: "chosen" },
    { kind: "chosen", channels: null },
    { kind: "chosen", channels: ["c1"] },
    { kind: "chosen", channels: {} },
    { kind: "chosen", channels: { w1: [] } },
    { kind: "chosen", channels: { w1: "c1" } },
    { kind: "chosen", channels: { "": ["c1"] } },
    { kind: "chosen", channels: { w1: ["c1", ""] } },
    { kind: "chosen", channels: { w1: ["c1", 7] } },
    { kind: "chosen", channels: { w1: ["c1"], w2: { c2: true } } },
  ])("asks for %o", (value) => {
    expect(readPosting(value)).toEqual(ASK);
  });
});

describe("postingCovers", () => {
  it("covers every channel, the chosen ones, or none", () => {
    expect(postingCovers(ALL, "w1", "c1")).toBe(true);
    expect(postingCovers(ASK, "w1", "c1")).toBe(false);
    const posting = chosen({ w1: ["c1"] });
    expect(postingCovers(posting, "w1", "c1")).toBe(true);
    expect(postingCovers(posting, "w1", "c2")).toBe(false);
    expect(postingCovers(posting, "w2", "c1")).toBe(false);
  });

  it("covers nothing for a name every object has", () => {
    for (const name of ["constructor", "__proto__", "toString"]) {
      expect(postingCovers(chosen({ w1: ["c1"] }), name, "length")).toBe(false);
    }
  });
});

describe("postingWithin", () => {
  it("drops the channels the grants don't cover", () => {
    const posting = chosen({ w1: ["c1", "c2"], w2: ["c3"] });
    expect(postingWithin(posting, { w1: some("c2", "c9") })).toEqual(chosen({ w1: ["c2"] }));
    expect(postingWithin(posting, { w3: some("c1") })).toEqual(ASK);
    expect(postingWithin(posting, {})).toEqual(ASK);
  });

  it("keeps every channel while anything is granted", () => {
    expect(postingWithin(ALL, { w1: some("c1") })).toBe(ALL);
    expect(postingWithin(ALL, { w1: { all: true, channelIds: [] } })).toBe(ALL);
    expect(postingWithin(ALL, { w1: some() })).toEqual(ASK);
    expect(postingWithin(ALL, {})).toEqual(ASK);
  });

  it("gives the same setting back when nothing changed", () => {
    const posting = chosen({ w1: ["c1"], w2: ["c3"] });
    const grants = { w1: some("c1", "c2"), w2: { all: true, channelIds: [] } };
    expect(postingWithin(posting, grants)).toBe(posting);
    expect(postingWithin(ASK, grants)).toBe(ASK);
  });
});

describe("withoutChannel", () => {
  it("takes one channel out, and asks after the last", () => {
    const posting = chosen({ w1: ["c1", "c2"], w2: ["c3"] });
    expect(withoutChannel(posting, "w1", "c1")).toEqual(chosen({ w1: ["c2"], w2: ["c3"] }));
    expect(withoutChannel(posting, "w2", "c3")).toEqual(chosen({ w1: ["c1", "c2"] }));
    expect(withoutChannel(posting, "w2", "c1")).toBe(posting);
    expect(withoutChannel(chosen({ w1: ["c1"] }), "w1", "c1")).toEqual(ASK);
  });

  it("turns every channel off whole", () => {
    expect(withoutChannel(ALL, "w1", "c1")).toEqual(ASK);
    expect(withoutChannel(ASK, "w1", "c1")).toEqual(ASK);
  });
});

describe("comparing settings", () => {
  it("knows the same setting in another order", () => {
    const posting = chosen({ w1: ["c1", "c2"], w2: ["c3"] });
    expect(samePosting(posting, chosen({ w2: ["c3"], w1: ["c2", "c1"] }))).toBe(true);
    expect(samePosting(posting, chosen({ w1: ["c1", "c2"] }))).toBe(false);
    expect(samePosting(posting, ALL)).toBe(false);
    expect(samePosting(ALL, { kind: "all" })).toBe(true);
    expect(samePosting(ASK, { kind: "ask" })).toBe(true);
    expect(samePosting(ASK, ALL)).toBe(false);
  });

  it("knows when one allows more", () => {
    const one = chosen({ w1: ["c1"] });
    const two = chosen({ w1: ["c1", "c2"] });
    for (const [before, after] of [
      [ASK, one],
      [ASK, ALL],
      [one, two],
      [two, ALL],
      [two, chosen({ w1: ["c3"] })],
    ]) {
      expect(postingAllowsMore(before, after)).toBe(true);
    }
    for (const [before, after] of [
      [one, ASK],
      [ALL, ASK],
      [two, one],
      [ALL, two],
      [one, one],
      [ALL, ALL],
    ]) {
      expect(postingAllowsMore(before, after)).toBe(false);
    }
  });

  it("lists the chosen channels", () => {
    expect(chosenChannels(chosen({ w1: ["c1"], w2: ["c3"] }))).toEqual([
      { workspaceId: "w1", channelId: "c1" },
      { workspaceId: "w2", channelId: "c3" },
    ]);
    expect(chosenChannels(ALL)).toEqual([]);
  });
});

describe("notifiesEveryone", () => {
  it.each(["@channel", "Hi @here", "@HERE: look", "a@Channel.org", "**@here**", "`@channels`"])(
    "finds one in %s",
    (text) => {
      expect(notifiesEveryone(text)).toBe(true);
    },
  );

  it.each(["", "Hello", "the channel is here", "@ here", "<@0b5f> hi", "@chan"])(
    "finds none in %s",
    (text) => {
      expect(notifiesEveryone(text)).toBe(false);
    },
  );
});

describe("createPostLimit", () => {
  it("gives ten in ten minutes, each free again ten minutes after it was taken", () => {
    let at = 0;
    const limit = createPostLimit(() => at);
    for (let index = 0; index < 10; index += 1) {
      at = index * 1000;
      expect(limit.take("a")).toBe(true);
    }
    at = 599_999;
    expect(limit.take("a")).toBe(false);
    at = 600_000;
    expect(limit.take("a")).toBe(true);
    expect(limit.take("a")).toBe(false);
    at = 601_000;
    expect(limit.take("a")).toBe(true);
    expect(limit.take("a")).toBe(false);
  });

  it("counts each agent alone", () => {
    const limit = createPostLimit(() => 0, 1, 1000);
    expect(limit.take("a")).toBe(true);
    expect(limit.take("a")).toBe(false);
    expect(limit.take("b")).toBe(true);
  });

  it("takes a post back that was not sent", () => {
    const limit = createPostLimit(() => 0, 1, 1000);
    limit.giveBack("a");
    expect(limit.take("a")).toBe(true);
    limit.giveBack("a");
    expect(limit.take("a")).toBe(true);
    expect(limit.take("a")).toBe(false);
  });
});

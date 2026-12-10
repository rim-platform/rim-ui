import { describe, expect, it } from "vitest";

import { ConversationTypeEnum } from "../../../core/graphql/generated/schema-types";
import { makeMention, makeProject } from "../__fixtures__/projects";
import { projectNews } from "./projectNews";

const COUNTS = { c1: 4, c2: 1, group: 7, dm: 9, other: 3 };
const SPACE_OF = { c1: "w1", c2: "w1", group: "w1", dm: "direct", other: "w2" };
const JOINED: Record<string, ReadonlySet<string>> = {
  w1: new Set(["c1", "c2", "quiet"]),
  w2: new Set(["other"]),
};
const newsOf = (project: ReturnType<typeof makeProject>, items = [makeMention("n1", "w1", "c1")]) =>
  projectNews(project, items, COUNTS, SPACE_OF, (id) => JOINED[id]);

describe("projectNews", () => {
  it("makes one row of a whole workspace, without its groups", () => {
    const project = makeProject("a", "A", { w1: { all: true, channelIds: [] } });
    const news = newsOf(project, [
      makeMention("n1", "w1", "c1"),
      makeMention("n2", "w1", "group", ConversationTypeEnum.GROUP),
      makeMention("n3", "w2", "other"),
    ]);
    expect(news.rows).toEqual([{ kind: "workspace", workspaceId: "w1", count: 5, channels: 2 }]);
    expect(news.mentions.map((item) => item.id)).toEqual(["n1"]);
    expect(news).toMatchObject({ mentionCount: 1, messageCount: 5 });
  });

  it("makes a row of each listed channel with something unread", () => {
    const places = {
      w1: { all: false, channelIds: ["c2", "quiet"] },
      w2: { all: false, channelIds: ["other"] },
    };
    const news = newsOf(makeProject("a", "A", places));
    expect(news.rows).toEqual([
      { kind: "channel", workspaceId: "w1", conversationId: "c2", count: 1 },
      { kind: "channel", workspaceId: "w2", conversationId: "other", count: 3 },
    ]);
    expect(news).toMatchObject({ mentionCount: 0, messageCount: 4 });
  });

  it("never counts a direct message", () => {
    const news = newsOf(makeProject("a", "A", { direct: { all: true, channelIds: [] } }), [
      makeMention("n1", "direct", "dm", ConversationTypeEnum.DIRECT),
    ]);
    expect(news).toEqual({ mentions: [], rows: [], mentionCount: 0, messageCount: 0 });
  });

  it("leaves out a mention whose conversation is no longer there", () => {
    const gone = { ...makeMention("n1", "w1", "c1"), conversation: null };
    const project = makeProject("a", "A", { w1: { all: true, channelIds: [] } });
    expect(newsOf(project, [gone]).mentions).toEqual([]);
  });

  it("counts a channel in each project that has it", () => {
    const places = { w1: { all: false, channelIds: ["c1"] } };
    for (const id of ["a", "b"]) {
      expect(newsOf(makeProject(id, id, places))).toMatchObject({
        mentionCount: 1,
        messageCount: 4,
      });
    }
  });
});

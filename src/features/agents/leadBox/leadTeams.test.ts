import { describe, expect, it } from "vitest";

import { ConversationTypeEnum } from "../../../core/graphql/generated/schema-types";
import { makeProject } from "../../projects/__fixtures__/projects";
import { makeTeam } from "./__fixtures__/leadBox";
import {
  LEADS_DESKTOP_ONLY,
  NO_LEAD_TEAMS,
  NO_LEADS_IN_DIRECT,
  NO_LEADS_IN_ENCRYPTED,
  leadBoxRefusal,
  offeredTeams,
  readLeadLine,
  type OfferedTeam,
} from "./leadTeams";

const HERE = { "ws-1": { all: false, channelIds: ["conv-1"] } };

function team(teamName: string, projectName = "Relay"): OfferedTeam {
  return {
    projectId: projectName.toLowerCase(),
    projectName,
    teamId: `${projectName}/${teamName}`.toLowerCase(),
    teamName,
  };
}

/** The team names and tasks a line matches, or `null` when it is no lead line. */
function read(text: string, teams: OfferedTeam[]) {
  return readLeadLine(text, teams)?.matches.map((match) => [
    `${match.team.projectName}/${match.team.teamName}`,
    match.task,
  ]);
}

describe("offeredTeams", () => {
  it("lists the channel's projects first, then by name, with teams in the person's order", () => {
    const on = (...names: string[]) => ({
      teams: { on: true, teams: names.map((name) => makeTeam(name.toLowerCase(), name)) },
    });
    const projects = [
      makeProject("s", "Site", {}, on("Web")),
      makeProject("d", "Docs", {}, on("Writers")),
      makeProject("r", "Relay", HERE, on("Ops", "Backend")),
      makeProject("a", "App", { "ws-1": { all: true, channelIds: [] } }, on("Mobile")),
      makeProject("x", "Off", HERE, { teams: { on: false, teams: [makeTeam("t", "Hidden")] } }),
    ];
    expect(
      offeredTeams(projects, "ws-1", "conv-1").map((item) => [item.projectName, item.teamName]),
    ).toEqual([
      ["App", "Mobile"],
      ["Relay", "Ops"],
      ["Relay", "Backend"],
      ["Docs", "Writers"],
      ["Site", "Web"],
    ]);
  });
});

describe("readLeadLine", () => {
  const FRONT = team("Front");
  const FRONT_END = team("Front end");
  const OPS = team("Ops");
  const teams = [FRONT, FRONT_END, OPS];

  it.each(["", "lead", "/leader", "/leads now", "/lea", "say /lead Ops", "/lead-ops"])(
    "takes %j for no lead line",
    (text) => {
      expect(readLeadLine(text, teams)).toBeNull();
    },
  );

  it("offers every team while none is typed", () => {
    for (const text of ["/lead", "/lead ", "/LEAD\n"]) {
      expect(read(text, teams)?.map(([name]) => name)).toEqual([
        "Relay/Front",
        "Relay/Front end",
        "Relay/Ops",
      ]);
    }
  });

  it("offers the teams whose names start with what is typed, in any case", () => {
    expect(read("/lead FR", teams)).toEqual([
      ["Relay/Front", ""],
      ["Relay/Front end", ""],
    ]);
    expect(read("/Lead o", teams)).toEqual([["Relay/Ops", ""]]);
  });

  it("picks the longest whole name and leaves the rest as the task", () => {
    expect(read("/lead front fix the header", teams)).toEqual([["Relay/Front", "fix the header"]]);
    expect(read("/lead front END  fix\nthe header ", teams)).toEqual([
      ["Relay/Front end", "fix\nthe header"],
    ]);
    expect(read("/lead front", teams)).toEqual([["Relay/Front", ""]]);
  });

  it("matches a name only when it ends there", () => {
    expect(read("/lead opsy check", teams)).toEqual([]);
    expect(readLeadLine("/lead nobody do it", teams)).toEqual({
      query: "nobody do it",
      matches: [],
    });
  });

  it("offers a name every project that has it", () => {
    expect(read("/lead ops restart", [OPS, team("OPS", "Site"), FRONT])).toEqual([
      ["Relay/Ops", "restart"],
      ["Site/OPS", "restart"],
    ]);
  });
});

describe("leadBoxRefusal", () => {
  const channel = { conversationType: ConversationTypeEnum.CHANNEL, encryptedAt: null };
  const fine = { desktop: true, conversation: channel, inDirectSpace: false, hasTeams: true };

  it("lets a channel on the desktop start one", () => {
    expect(leadBoxRefusal(fine)).toBeNull();
  });

  it.each([
    ["the web", { desktop: false }, LEADS_DESKTOP_ONLY],
    ["a conversation not created yet", { conversation: undefined }, NO_LEADS_IN_DIRECT],
    [
      "a direct message",
      { conversation: { conversationType: ConversationTypeEnum.DIRECT } },
      NO_LEADS_IN_DIRECT,
    ],
    [
      "a group",
      { conversation: { conversationType: ConversationTypeEnum.GROUP } },
      NO_LEADS_IN_DIRECT,
    ],
    ["a direct space", { inDirectSpace: true }, NO_LEADS_IN_DIRECT],
    [
      "an encrypted conversation",
      { conversation: { ...channel, encryptedAt: "2026-12-01T00:00:00Z" } },
      NO_LEADS_IN_ENCRYPTED,
    ],
    ["no teams", { hasTeams: false }, NO_LEAD_TEAMS],
  ])("refuses %s", (_where, change, sentence) => {
    expect(leadBoxRefusal({ ...fine, ...change })).toBe(sentence);
  });
});

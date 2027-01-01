import { describe, expect, it } from "vitest";

import { ConversationTypeEnum } from "../../../core/graphql/generated/schema-types";
import { makeProject } from "../../projects/__fixtures__/projects";
import { makeTeam } from "./__fixtures__/leadBox";
import {
  LEADS_DESKTOP_ONLY,
  NO_LEAD_TEAMS,
  NO_LEADS_IN_DIRECT,
  NO_LEADS_IN_ENCRYPTED,
  atRows,
  leadBoxRefusal,
  offeredLeads,
  offeredTeams,
  readAtLine,
  readLeadLine,
  type OfferedLead,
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

function lead(title: string, fields: Partial<OfferedLead> = {}): OfferedLead {
  return {
    sessionKey: title.toLowerCase(),
    title,
    projectId: "relay",
    projectName: "Relay",
    teamId: "t1",
    teamName: "Backend",
    status: "ready",
    ...fields,
  };
}

/** Whether an `@` line is complete, and the names and tasks it can mean, leads first. */
function at(text: string, teams: OfferedTeam[], leads: OfferedLead[] = []) {
  const line = readAtLine(text, teams, leads);
  if (!line) return null;
  return [
    line.complete,
    ...line.leads.map((match) => [match.lead.title, match.task]),
    ...line.teams.map((match) => [`${match.team.projectName}/${match.team.teamName}`, match.task]),
  ];
}

describe("readAtLine", () => {
  const TEAMS = [team("Front"), team("Front end"), team("Backend")];

  it("is none for a text that does not start with @", () => {
    for (const text of ["", "front", " @front", "hi @front", "a@front.example"]) {
      expect(at(text, TEAMS)).toBeNull();
    }
  });

  it("lists the names a part of one starts, with its spaces, in any case", () => {
    expect(at("@", TEAMS)).toEqual([
      false,
      ["Relay/Front", ""],
      ["Relay/Front end", ""],
      ["Relay/Backend", ""],
    ]);
    expect(at("@BACK", TEAMS)).toEqual([false, ["Relay/Backend", ""]]);
    expect(at("@front e", [team("Front end")])).toEqual([false, ["Relay/Front end", ""]]);
    expect(at("@nobody", TEAMS)).toEqual([false]);
    expect(at("@fronts fix", TEAMS)).toEqual([false]);
  });

  it("takes the longest whole name, and the rest as the task", () => {
    expect(at("@front fix it", TEAMS)).toEqual([true, ["Relay/Front", "fix it"]]);
    expect(at("@FRONT END  fix\nit ", TEAMS)).toEqual([true, ["Relay/Front end", "fix\nit"]]);
    expect(at("@front", TEAMS)).toEqual([true, ["Relay/Front", ""]]);
    expect(readAtLine("@fRoNt fix", TEAMS, [])?.name).toBe("fRoNt");
    expect(readAtLine("@fro", TEAMS, [])?.name).toBeNull();
  });

  it("ends a name at punctuation, which is not part of the task", () => {
    for (const mark of [",", ".", ":", ";", "!", "?", "..."]) {
      expect(at(`@backend${mark} fix it`, TEAMS)).toEqual([true, ["Relay/Backend", "fix it"]]);
    }
    expect(at("@backend.example", TEAMS)).toEqual([true, ["Relay/Backend", "example"]]);
    expect(at("@backend-example", TEAMS)).toEqual([false]);
  });

  it("gives every team and lead of exactly the name", () => {
    const teams = [team("Backend"), team("backend", "Site"), team("Back")];
    const leads = [lead("Backend"), lead("Backend lead")];
    expect(at("@backend go", teams, leads)).toEqual([
      true,
      ["Backend", "go"],
      ["Relay/Backend", "go"],
      ["Site/backend", "go"],
    ]);
    expect(at("@backend lead go", teams, leads)).toEqual([true, ["Backend lead", "go"]]);
  });

  it("never means a name that notifies everyone", () => {
    const teams = [team("Here"), team("channel"), team("Channel ops"), team("Hereford")];
    expect(at("@here fix it", teams, [lead("HERE")])).toEqual([false]);
    expect(at("@channel", teams)).toEqual([false]);
    expect(at("@here", teams)).toEqual([false]);
    expect(at("@her", teams)).toEqual([false, ["Relay/Hereford", ""]]);
  });
});

describe("atRows", () => {
  const TEAMS = [team("Front"), team("Front end"), team("Ops")];
  const rows = (text: string, caret = text.length, leads: OfferedLead[] = []) =>
    atRows(text, caret, TEAMS, leads).map((row) =>
      row.kind === "team" ? [row.team.teamName, row.task] : [row.lead.title, row.task],
    );

  it("lists leads, then teams, three at most", () => {
    expect(rows("@", 1, [lead("Sync"), lead("Oauth")])).toEqual([
      ["Sync", ""],
      ["Oauth", ""],
      ["Front", ""],
    ]);
  });

  it("closes once the name has ended", () => {
    expect(rows("@ops")).toEqual([["Ops", ""]]);
    for (const text of ["@ops ", "@ops, ", "@ops:x", "@ops fix", "hi @ops", "ops"]) {
      expect(rows(text)).toEqual([]);
    }
  });

  it("keeps what is written after the caret as the task", () => {
    expect(rows("@o fix it", 2)).toEqual([["Ops", "fix it"]]);
    expect(rows("@ops, fix it", 3)).toEqual([["Ops", "fix it"]]);
    expect(rows("@fix it", 1).map(([, task]) => task)).toEqual(["fix it", "fix it", "fix it"]);
  });
});

describe("offeredLeads", () => {
  it("offers the live ones, those started from the channel first, then by title", () => {
    const leads = [
      lead("Zoo"),
      lead("Ant", { status: "working" }),
      lead("Gone", { status: "ended" }),
      lead("Broke", { status: "failed" }),
      lead("Here", { status: "waiting" }),
      lead("Elsewhere", { status: "starting" }),
    ];
    const origin = { workspaceId: "ws-1", conversationId: "conv-1", rootMessageId: "root-1" };
    const origins = {
      here: origin,
      gone: origin,
      elsewhere: { ...origin, conversationId: "conv-2" },
    };
    expect(offeredLeads(leads, origins, "ws-1", "conv-1").map(({ title }) => title)).toEqual([
      "Here",
      "Ant",
      "Elsewhere",
      "Zoo",
    ]);
  });
});

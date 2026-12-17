import { describe, expect, it } from "vitest";

import {
  DEFAULT_MAX_WORKERS,
  MAX_TEAMS,
  MAX_WORKERS_LIMIT,
  TEAM_INSTRUCTIONS_LENGTH,
  defaultTeams,
  newTeam,
  readTeams,
  type AgentTeam,
} from "./projectTeam";

/** Stored settings with one team holding `fields`, besides an id and a name. */
function oneTeam(fields: Record<string, unknown>) {
  return { on: true, teams: [{ id: "t1", name: "Frontend", ...fields }] };
}

/** The one team read from stored settings holding `fields`. */
function readOne(fields: Record<string, unknown>): AgentTeam {
  return readTeams(oneTeam(fields)).teams[0];
}

/** A well-formed team with `id` and `name` and nothing allowed. */
function team(id: string, name: string): AgentTeam {
  return {
    id,
    name,
    programs: {},
    maxWorkers: DEFAULT_MAX_WORKERS,
    reportChannel: null,
    leadInstructions: "",
    workerInstructions: "",
  };
}

describe("project team settings", () => {
  it("starts off, with no team", () => {
    expect(defaultTeams()).toEqual({ on: false, teams: [] });
  });

  it("reads anything that is not an object as the defaults", () => {
    for (const value of [undefined, null, 7, "on", [], true, {}]) {
      expect(readTeams(value)).toEqual(defaultTeams());
    }
  });

  it("is on only when stored as true", () => {
    expect(readTeams({ on: true, teams: [] }).on).toBe(true);
    expect(readTeams({ on: "true", teams: [] }).on).toBe(false);
    expect(readTeams({ on: 1, teams: [] }).on).toBe(false);
  });

  it("reads teams with their ids, and their names trimmed", () => {
    expect(
      readTeams({
        on: true,
        teams: [
          { id: "t1", name: "  Frontend ", programs: { p: { models: "any" } }, maxWorkers: 2 },
          { id: "t2", name: "DevOps" },
        ],
      }),
    ).toEqual({
      on: true,
      teams: [
        {
          id: "t1",
          name: "Frontend",
          programs: { p: { models: "any", defaultModel: null } },
          maxWorkers: 2,
          reportChannel: null,
          leadInstructions: "",
          workerInstructions: "",
        },
        team("t2", "DevOps"),
      ],
    });
  });

  it("drops teams without an id or a name of 1 to 40 characters", () => {
    const teams = readTeams({
      on: true,
      teams: [
        { name: "No id" },
        { id: "", name: "Empty id" },
        { id: 7, name: "Number id" },
        { id: "t1" },
        { id: "t2", name: "   " },
        { id: "t3", name: "x".repeat(41) },
        { id: "t4", name: ` ${"y".repeat(40)} ` },
        null,
        "t5",
      ],
    }).teams;
    expect(teams).toEqual([team("t4", "y".repeat(40))]);
  });

  it("keeps the first of teams with the same id or the same name in any case", () => {
    const teams = readTeams({
      on: true,
      teams: [
        { id: "t1", name: "Frontend" },
        { id: "t1", name: "Backend" },
        { id: "t2", name: "FRONTEND" },
        { id: "t3", name: "Security" },
      ],
    }).teams;
    expect(teams).toEqual([team("t1", "Frontend"), team("t3", "Security")]);
  });

  it("keeps at most 10 teams", () => {
    const stored = Array.from({ length: 12 }, (_, index) => ({
      id: `t${index}`,
      name: `T${index}`,
    }));
    const teams = readTeams({ on: true, teams: stored }).teams;
    expect(teams).toHaveLength(MAX_TEAMS);
    expect(teams.map((item) => item.id)).toEqual(stored.slice(0, 10).map((item) => item.id));
  });

  it("reads teams only from a list", () => {
    expect(readTeams({ on: true, teams: { t1: { id: "t1", name: "A" } } })).toEqual({
      on: true,
      teams: [],
    });
  });

  it("reads a single unnamed team as one team named Team", () => {
    expect(
      readTeams({
        on: true,
        programs: { "p-claude": { models: "any" } },
        maxWorkers: 4,
        reportChannel: { workspaceId: "w1", channelId: "c1" },
      }),
    ).toEqual({
      on: true,
      teams: [
        {
          id: "team",
          name: "Team",
          programs: { "p-claude": { models: "any", defaultModel: null } },
          maxWorkers: 4,
          reportChannel: { workspaceId: "w1", channelId: "c1" },
          leadInstructions: "",
          workerInstructions: "",
        },
      ],
    });
  });

  it("reads a single unnamed team only when its programs are an object", () => {
    expect(readTeams({ on: true, programs: [{ models: "any" }] })).toEqual({
      on: true,
      teams: [],
    });
    expect(readTeams({ on: true, maxWorkers: 2 })).toEqual({ on: true, teams: [] });
  });

  it("keeps programs whose models are any or a list, and drops the rest", () => {
    const read = readOne({
      programs: {
        "p-claude": { models: "any" },
        "p-codex": { models: ["gpt-5", "o3"] },
        "p-none": { models: [] },
        "p-all": { models: "all" },
        "p-missing": {},
        "p-null": null,
        "": { models: "any" },
      },
    });
    expect(read.programs).toEqual({
      "p-claude": { models: "any", defaultModel: null },
      "p-codex": { models: ["gpt-5", "o3"], defaultModel: null },
      "p-none": { models: [], defaultModel: null },
    });
  });

  it("reads programs only from an object", () => {
    expect(readOne({ programs: [{ models: "any" }] }).programs).toEqual({});
    expect(readOne({ programs: "p-claude" }).programs).toEqual({});
  });

  it("keeps only non-empty string models, without repeats, at most 50", () => {
    const many = Array.from({ length: 60 }, (_, index) => `m${index}`);
    const read = readOne({
      programs: {
        a: { models: ["opus", "", 7, null, "opus", "sonnet"] },
        b: { models: many },
      },
    });
    expect(read.programs.a).toEqual({ models: ["opus", "sonnet"], defaultModel: null });
    expect(read.programs.b).toEqual({ models: many.slice(0, 50), defaultModel: null });
  });

  it("keeps a default model that is text and, with a list of models, one of them", () => {
    const read = readOne({
      programs: {
        any: { models: "any", defaultModel: "opus" },
        listed: { models: ["opus", "sonnet"], defaultModel: "sonnet" },
        outside: { models: ["opus"], defaultModel: "haiku" },
        cutOff: {
          models: [...Array.from({ length: 50 }, (_, i) => `m${i}`), "late"],
          defaultModel: "late",
        },
        empty: { models: "any", defaultModel: "" },
        number: { models: "any", defaultModel: 4 },
        object: { models: ["opus"], defaultModel: { value: "opus" } },
        missing: { models: "any" },
      },
    });
    expect(read.programs.any.defaultModel).toBe("opus");
    expect(read.programs.listed.defaultModel).toBe("sonnet");
    expect(read.programs.outside.defaultModel).toBeNull();
    expect(read.programs.cutOff.defaultModel).toBeNull();
    expect(read.programs.empty.defaultModel).toBeNull();
    expect(read.programs.number.defaultModel).toBeNull();
    expect(read.programs.object.defaultModel).toBeNull();
    expect(read.programs.missing.defaultModel).toBeNull();
  });

  it("keeps lead and worker instructions trimmed and cut, and reads anything else as empty", () => {
    const read = readOne({
      leadInstructions: "  Plan first.\n ",
      workerInstructions: "Run tests.",
    });
    expect(read.leadInstructions).toBe("Plan first.");
    expect(read.workerInstructions).toBe("Run tests.");
    const long = readOne({
      leadInstructions: ` ${"a".repeat(TEAM_INSTRUCTIONS_LENGTH + 10)}`,
      workerInstructions: "b".repeat(TEAM_INSTRUCTIONS_LENGTH),
    });
    expect(long.leadInstructions).toBe("a".repeat(TEAM_INSTRUCTIONS_LENGTH));
    expect(long.workerInstructions).toBe("b".repeat(TEAM_INSTRUCTIONS_LENGTH));
    for (const junk of [undefined, null, 7, ["x"], { text: "x" }, true]) {
      const junkRead = readOne({ leadInstructions: junk, workerInstructions: junk });
      expect(junkRead.leadInstructions).toBe("");
      expect(junkRead.workerInstructions).toBe("");
    }
  });

  it("clamps a whole number of workers into 1 to 5, and reads anything else as 3", () => {
    expect(readOne({ maxWorkers: 2 }).maxWorkers).toBe(2);
    expect(readOne({ maxWorkers: 0 }).maxWorkers).toBe(1);
    expect(readOne({ maxWorkers: -4 }).maxWorkers).toBe(1);
    expect(readOne({ maxWorkers: 9 }).maxWorkers).toBe(MAX_WORKERS_LIMIT);
    expect(readOne({ maxWorkers: 2.5 }).maxWorkers).toBe(DEFAULT_MAX_WORKERS);
    expect(readOne({ maxWorkers: "4" }).maxWorkers).toBe(DEFAULT_MAX_WORKERS);
    expect(readOne({ maxWorkers: Number.NaN }).maxWorkers).toBe(DEFAULT_MAX_WORKERS);
  });

  it("keeps a report channel only with both ids", () => {
    expect(
      readOne({ reportChannel: { workspaceId: "w1", channelId: "c1" } }).reportChannel,
    ).toEqual({ workspaceId: "w1", channelId: "c1" });
    expect(
      readOne({ reportChannel: { workspaceId: "w1", channelId: "" } }).reportChannel,
    ).toBeNull();
    expect(readOne({ reportChannel: { workspaceId: "w1" } }).reportChannel).toBeNull();
    expect(
      readOne({ reportChannel: { workspaceId: 1, channelId: "c1" } }).reportChannel,
    ).toBeNull();
    expect(readOne({ reportChannel: "w1/c1" }).reportChannel).toBeNull();
  });

  it("drops fields it does not know", () => {
    expect(
      readTeams({
        on: true,
        extra: "x",
        teams: [
          {
            id: "t1",
            name: "A",
            extra: 1,
            reportChannel: { workspaceId: "w", channelId: "c", x: 1 },
          },
        ],
      }),
    ).toEqual({
      on: true,
      teams: [{ ...team("t1", "A"), reportChannel: { workspaceId: "w", channelId: "c" } }],
    });
  });
});

describe("a new team", () => {
  it("gets a new id, the trimmed name, nothing allowed and no instructions", () => {
    const made = newTeam("  Frontend ", []);
    expect(made).toEqual({
      id: expect.any(String),
      name: "Frontend",
      programs: {},
      maxWorkers: 3,
      reportChannel: null,
      leadInstructions: "",
      workerInstructions: "",
    });
    expect(made?.id).not.toBe("");
    expect(newTeam("Frontend", [])?.id).not.toBe(made?.id);
  });

  it("is refused an empty name or one of 41 characters", () => {
    expect(newTeam("", [])).toBeNull();
    expect(newTeam("   ", [])).toBeNull();
    expect(newTeam("x".repeat(41), [])).toBeNull();
    expect(newTeam("x".repeat(40), [])?.name).toBe("x".repeat(40));
  });

  it("is refused a name another team has in another case", () => {
    expect(newTeam("frontend", [team("t1", "Frontend")])).toBeNull();
    expect(newTeam("Backend", [team("t1", "Frontend")])?.name).toBe("Backend");
  });

  it("is refused when the project has 10 teams", () => {
    const ten = Array.from({ length: 10 }, (_, index) => team(`t${index}`, `T${index}`));
    expect(newTeam("Eleventh", ten)).toBeNull();
    expect(newTeam("Tenth", ten.slice(0, 9))?.name).toBe("Tenth");
  });
});
